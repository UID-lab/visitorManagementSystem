import { ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { createMailTransport, mailErrorDetails, replyAddress, verifiedSender } from '../../common/mail/transport';
import { DataSource, EntityManager } from 'typeorm';
import { AuthedUser } from '../../common/auth.types';
import { logger } from '../../common/logger';
import { redisClient } from '../../common/redis.module';
import { hashToken, resetOrigin } from './reset-link';
import { renderEmail } from '../../common/mail/templates';

const staffRoles = "'HOST','APPROVER','SECURITY','RECEPTION'";
const hash = hashToken;
const protectedAccount = (id: string, email: string) => id === 'user-super' ||
  (process.env.RESET_PROTECTED_EMAILS ?? '').split(',').some(value => value.trim().toLowerCase() === email.toLowerCase());

function scope(actor: AuthedUser) {
  if (actor.roles.some(role => role.roleCode === 'SUPER_ADMIN')) return { sql: '', args: [] };
  const branches = actor.roles.filter(role => role.roleCode === 'BRANCH_ADMIN' && role.branchId).map(role => role.branchId);
  if (!branches.length) throw new ForbiddenException();
  return { sql: `AND EXISTS (SELECT 1 FROM user_roles g JOIN roles role ON role.id=g.role_id
       WHERE g.user_id=u.id AND g.branch_id IN (?) AND role.code IN (${staffRoles}))
     AND (SELECT COUNT(*) FROM user_roles g WHERE g.user_id=u.id)=1`, args: [branches] };
}

function transport() {
  return createMailTransport();
}
@Injectable()
export class PasswordResetService {
  constructor(private db: DataSource) {}

  private audit(db: EntityManager, user: { id: string; tenant_id: string; branch_id?: string }, action: string, actor?: string) {
    return db.query(`INSERT INTO audit_log (id,tenant_id,branch_id,actor_user_id,action,entity_kind,entity_id)
      VALUES (UUID(),?,?,?,?, 'USER',?)`, [user.tenant_id, user.branch_id ?? null, actor ?? null, action, user.id]);
  }

  async request(email: string) {
    const confirmation = { message: 'Reset request submitted' };
    if (!await redisClient.set('reset:request:' + hash(email), '1', 'EX', 300, 'NX')) return confirmation;
    const user = await this.db.transaction(async db => {
      const matches = await db.query(`SELECT id, tenant_id, email FROM users
        WHERE email=? AND is_active=TRUE AND password_hash IS NOT NULL ORDER BY id LIMIT 2 FOR UPDATE`, [email]);
      if (matches.length !== 1 || protectedAccount(matches[0].id, matches[0].email)) return;
      const user = matches[0];
      const [existing] = await db.query('SELECT status, expires_at FROM password_reset_requests WHERE user_id=?', [user.id]);
      // A valid ISSUED token may be the employee's welcome/setup link, not an admin-approved
      // recovery link. A fresh recovery request must revoke it and enter the admin review queue.
      if (existing?.status === 'PENDING_ADMIN_REVIEW') return;
      await db.query(`INSERT INTO password_reset_requests (id,user_id,status)
        VALUES (?,?,'PENDING_ADMIN_REVIEW') ON DUPLICATE KEY UPDATE status='PENDING_ADMIN_REVIEW',
        token_hash=NULL, expires_at=NULL, requested_at=NOW(6)`, [randomUUID(), user.id]);
      const [branch] = await db.query(`SELECT MIN(branch_id) AS branch_id FROM user_roles WHERE user_id=?`, [user.id]);
      await this.audit(db, { ...user, branch_id: branch.branch_id }, 'PASSWORD_RESET_REQUESTED');
      const [request] = await db.query('SELECT requested_at AS requestedAt FROM password_reset_requests WHERE user_id=?', [user.id]);
      return { ...user, requestedAt: request.requestedAt };
    });
    if (user) void this.notifyAdmins(user).catch(error => logger.warn({ userId: user.id, ...mailErrorDetails(error) }, 'password_reset.admin_notification_failed'));
    return confirmation;
  }

  private async notifyAdmins(user: { id: string; tenant_id: string; requestedAt: Date | string }) {
    const admins: { email: string }[] = await this.db.query(`SELECT DISTINCT admin.email FROM users admin
      JOIN user_roles ur ON ur.user_id=admin.id JOIN roles r ON r.id=ur.role_id
      WHERE admin.tenant_id=? AND admin.is_active=TRUE AND admin.id<>? AND (
        r.code='SUPER_ADMIN' OR (r.code='BRANCH_ADMIN' AND EXISTS (
          SELECT 1 FROM user_roles g JOIN roles role ON role.id=g.role_id WHERE g.user_id=? AND g.branch_id=ur.branch_id
          AND role.code IN (${staffRoles})) AND (SELECT COUNT(*) FROM user_roles g WHERE g.user_id=?)=1))`,
    [user.tenant_id, user.id, user.id, user.id]);
    if (!admins.length || !process.env.VISITOR_MAIL_FROM) return;
    const mailer = transport();
    const requestedAt = new Date(user.requestedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    for (const { email } of admins) {
      try {
        const result = await mailer.sendMail({ from: process.env.VISITOR_MAIL_FROM, to: email,
          subject: 'HATSOFF password reset request', text: `A staff password reset request was raised at ${requestedAt} IST. Review it in Employee & Admin Management.` });
        if (!result.accepted.length) throw Object.assign(new Error('Recipient rejected'), { code: 'SMTP_RECIPIENT_REJECTED' });
      } catch (error) {
        // One unreachable admin must not stop notification of the remaining admins.
        logger.warn({ userId: user.id, ...mailErrorDetails(error) }, 'password_reset.admin_notification_failed');
      }
    }
  }

  async pending(actor: AuthedUser) {
    const { sql, args } = scope(actor);
    const rows: { userId: string; email: string }[] = await this.db.query(`SELECT u.id AS userId,u.email,u.full_name AS fullName,r.requested_at AS requestedAt
      FROM password_reset_requests r JOIN users u ON u.id=r.user_id WHERE u.tenant_id=? AND u.is_active=TRUE
      AND r.status='PENDING_ADMIN_REVIEW' AND u.id<>? ${sql} ORDER BY r.requested_at, r.id`, [actor.tenantId, actor.userId, ...args]);
    return rows.filter(row => !protectedAccount(row.userId, row.email));
  }

  async issue(actor: AuthedUser, id: string, origin?: string) {
    const publicOrigin = resetOrigin(origin);
    const token = randomBytes(32).toString('base64url');
    // 1) Commit the token first. The tenant row lock is held only for database work, never for the mail call.
    const prepared = await this.db.transaction(async db => {
      await db.query('SELECT id FROM tenants WHERE id=? FOR UPDATE', [actor.tenantId]);
      const [admin] = await db.query('SELECT email FROM users WHERE id=? AND tenant_id=? AND is_active=TRUE AND must_change_password=FALSE', [actor.userId, actor.tenantId]);
      const roles = await db.query('SELECT role.code AS roleCode, ur.branch_id AS branchId FROM user_roles ur JOIN roles role ON role.id=ur.role_id WHERE ur.user_id=?', [actor.userId]);
      const { sql, args } = scope({ ...actor, roles });
      const [user] = await db.query(`SELECT u.id,u.email,u.tenant_id,u.full_name AS fullName,u.must_change_password AS mustChange FROM users u
        WHERE u.tenant_id=? AND u.id=? AND u.is_active=TRUE AND u.password_hash IS NOT NULL ${sql} FOR UPDATE`, [actor.tenantId, id, ...args]);
      if (!admin || !user || actor.userId === id || protectedAccount(id, user.email)) throw new ForbiddenException('This account cannot be reset by you');
      const [previous] = await db.query('SELECT status FROM password_reset_requests WHERE user_id=?', [id]);
      await db.query(`INSERT INTO password_reset_requests (id,user_id,status,token_hash,expires_at)
        VALUES (?,?,'ISSUED',?,NOW(6)+INTERVAL 15 MINUTE) ON DUPLICATE KEY UPDATE
        status='ISSUED',token_hash=VALUES(token_hash),expires_at=VALUES(expires_at)`, [randomUUID(), id, hash(token)]);
      await db.query('UPDATE users SET must_change_password=TRUE,auth_version=auth_version+1 WHERE id=?', [id]);
      const [branch] = await db.query('SELECT MIN(branch_id) AS branch_id FROM user_roles WHERE user_id=?', [id]);
      await this.audit(db, { ...user, branch_id: branch.branch_id }, 'PASSWORD_RESET_ISSUED', actor.userId);
      return { admin, user, previousStatus: previous?.status as string | undefined };
    });

    // 2) Deliver after commit.
    const { admin, user } = prepared;
    const content = renderEmail({
      title: 'Set a new password', greeting: `Hi ${user.fullName || 'there'},`,
      paragraphs: ['Open this one-time link within 15 minutes:'],
      action: { label: 'Set new password', url: `${publicOrigin}/set-password#${token}` },
    });
    try {
      const result = await transport().sendMail({ from: process.env.NODE_ENV === 'production' ? verifiedSender() : admin.email,
        replyTo: replyAddress(admin.email), to: user.email, subject: 'Set a new HATSOFF password', ...content });
      if (!result.accepted.length) throw Object.assign(new Error('Recipient rejected'), { code: 'SMTP_RECIPIENT_REJECTED' });
    } catch (error) {
      logger.warn({ userId: id, adminId: actor.userId, ...mailErrorDetails(error) }, 'password_reset.delivery_failed');
      await this.revokeUndelivered(id, token, prepared.previousStatus, Boolean(Number(user.mustChange)));
      // The administrator must see the failure; the unusable token has been withdrawn so the request can be retried.
      throw new ServiceUnavailableException('The mail server could not send the reset link');
    }
    return { status: 'ISSUED' };
  }

  /** Withdraws a token that was never delivered so the request returns to its earlier state and can be retried. */
  private async revokeUndelivered(userId: string, token: string, previousStatus: string | undefined, previousMustChange: boolean) {
    try {
      await this.db.transaction(async db => {
        const restore = previousStatus && previousStatus !== 'ISSUED' ? previousStatus : 'PENDING_ADMIN_REVIEW';
        await db.query(previousStatus
          ? "UPDATE password_reset_requests SET status=?,token_hash=NULL,expires_at=NULL WHERE user_id=? AND token_hash=?"
          : "DELETE FROM password_reset_requests WHERE user_id=? AND token_hash=?",
        previousStatus ? [restore, userId, hash(token)] : [userId, hash(token)]);
        await db.query('UPDATE users SET must_change_password=? WHERE id=?', [previousMustChange, userId]);
      });
    } catch {
      logger.error({ userId }, 'password_reset.revoke_failed');
    }
  }

  async complete(token: string, password: string) {
    const digest = hash(token);
    const [candidate] = await this.db.query("SELECT user_id FROM password_reset_requests WHERE token_hash=? AND status='ISSUED' AND expires_at>NOW(6)", [digest]);
    if (!candidate) throw new ConflictException('Reset link is invalid or expired');
    const passwordHash = await argon2.hash(password);
    return this.db.transaction(async db => {
      const [user] = await db.query('SELECT id,tenant_id,email FROM users WHERE id=? AND is_active=TRUE FOR UPDATE', [candidate.user_id]);
      const result = await db.query(`UPDATE password_reset_requests SET status='COMPLETED',token_hash=NULL,expires_at=NULL
        WHERE user_id=? AND token_hash=? AND status='ISSUED' AND expires_at>NOW(6)`, [candidate.user_id, digest]);
      if (!user || protectedAccount(user.id, user.email) || result.affectedRows !== 1) throw new ConflictException('Reset link is invalid or expired');
      await db.query('UPDATE users SET password_hash=?,must_change_password=FALSE,auth_version=auth_version+1 WHERE id=?', [passwordHash, user.id]);
      const [branch] = await db.query('SELECT MIN(branch_id) AS branch_id FROM user_roles WHERE user_id=?', [user.id]);
      await this.audit(db, { ...user, branch_id: branch.branch_id }, 'PASSWORD_RESET_COMPLETED', user.id);
      return { status: 'COMPLETED' };
    });
  }
}
