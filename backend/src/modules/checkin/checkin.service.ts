import { Injectable, ConflictException, ForbiddenException, GoneException } from '@nestjs/common';
import { AuthedUser } from '../../common/auth.types';
import { assertResourcePermission } from '../../common/guards/permissions.guard';
import { DataSource } from 'typeorm';
import { redisClient } from '../../common/redis.module';
import { QueueProducer } from '../queue/queue.producer';

export interface CheckInResult {
  visitId: string; status: string; badgeNo: string;
  badgeHtml: string; hostNotified: boolean;
}

/**
 * Check-in/out (D4, D9). The synchronous path is:
 *   QR verify (stateless) → revocation check (Redis) → SELECT ... FOR UPDATE
 *   on the visit row → status/approval/blacklist guards → write checkin
 *   → upsert presence → queue notifications + badge.
 * The row lock serializes concurrent gate scans of the same QR; different
 * visitors never contend (different rows), which is what makes 500
 * concurrent check-ins a non-event.
 */
@Injectable()
export class CheckinService {
  constructor(private ds: DataSource, private queue: QueueProducer) {}

  async checkInByQr(qrToken: string, gateId: string, pin?: string, user?: AuthedUser): Promise<CheckInResult> {
    // 1. Stateless verify
    const parsed = this.verifyQr(qrToken);
    if (!parsed) throw new GoneException({ code: 'QR_INVALID_OR_EXPIRED', message: 'QR code is invalid or expired' });

    // 2. Revocation (invite canceled, visit cancelled)
    if (await redisClient.get(`qr:revoked:${parsed.visitId}`))
      throw new GoneException({ code: 'QR_REVOKED', message: 'This invite was cancelled' });

    return this.performCheckIn(parsed.visitId, gateId, pin, user);
  }

  async performCheckIn(visitId: string, gateId: string, pin?: string, user?: AuthedUser): Promise<CheckInResult> {
    return this.ds.transaction(async (em) => {
      const rows = await em.query(
        `SELECT v.id, v.status, v.scheduled_end, v.approval_policy, v.tenant_id, v.branch_id, v.visitor_id, v.host_user_id,
                vi.is_blacklisted, vi.full_name, vi.company, u.full_name AS host_name, b.emergency_mode
         FROM visits v
         JOIN visitors vi ON vi.id = v.visitor_id
         JOIN users u ON u.id = v.host_user_id
         JOIN branches b ON b.id = v.branch_id
         WHERE v.id = ? FOR UPDATE`,
        [visitId],
      );
      const v = rows[0];
      if (!v) throw new ConflictException({ code: 'VISIT_NOT_FOUND', message: 'No such visit' });
      if (user) {
        assertResourcePermission(user, v.tenant_id, v.branch_id, 'checkin.execute');
        const gates = await em.query('SELECT id FROM gates WHERE id=? AND branch_id=? AND is_active=TRUE', [gateId, v.branch_id]);
        if (!gates.length) throw new ForbiddenException('Gate is outside the visit branch or inactive');
      }
      if (v.is_blacklisted) throw new ForbiddenException({ code: 'VISITOR_BLACKLISTED', message: 'Blacklisted visitor' });
      if (!['APPROVED', 'INVITED'].includes(v.status))
        throw new ForbiddenException({ code: 'VISIT_NOT_APPROVED', message: `Visit status is ${v.status}` });
      if (new Date(v.scheduled_end).getTime() + 6 * 3600e3 < Date.now())
        throw new GoneException({ code: 'VISIT_EXPIRED', message: 'Scheduled window has passed' });

      const badgeNo = `${v.tenant_id.slice(0, 4).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

      // 3. Atomic check-in + presence upsert
      await em.query(
        `UPDATE visits SET status='CHECKED_IN', checked_in_at=NOW(6), checked_in_gate=?, badge_no=? WHERE id=?`,
        [gateId, badgeNo, visitId],
      );
      await em.query(
        `INSERT INTO presence (visit_id, branch_id, visitor_id, visitor_name, host_name, badge_no, since)
         VALUES (?,?,?,?,?,?,NOW(6))
         ON DUPLICATE KEY UPDATE since=VALUES(since)`,
        [visitId, v.branch_id, v.visitor_id, v.full_name, v.host_name, badgeNo],
      );

      // 4. Everything else is async and cannot fail the gate transaction.
      let hostNotified = true;
      try {
        await this.queue.enqueueCheckInNotification(visitId, v.host_user_id, v.full_name, v.branch_id);
      } catch { hostNotified = false; } // graceful degradation (NFR): queue down ⇒ false, check-in still succeeds
      const badgeHtml = this.renderBadge(v.full_name, v.company, v.host_name, badgeNo, v.scheduled_end);

      return { visitId, status: 'CHECKED_IN', badgeNo, badgeHtml, hostNotified };
    });
  }

  async checkOut(visitId: string, user?: AuthedUser): Promise<CheckInResult> {
    return this.ds.transaction(async (em) => {
      const v = (await em.query(`SELECT status, branch_id, badge_no, tenant_id FROM visits WHERE id=? FOR UPDATE`, [visitId]))[0];
      if (!v) throw new ConflictException('No such visit');
      if (user) assertResourcePermission(user, v.tenant_id, v.branch_id, 'checkout.execute');
      if (v.status !== 'CHECKED_IN') throw new ConflictException({ code: 'NOT_CHECKED_IN', message: 'Visitor is not checked in' });
      await em.query(`UPDATE visits SET status='CHECKED_OUT', checked_out_at=NOW(6) WHERE id=?`, [visitId]);
      await em.query(`DELETE FROM presence WHERE visit_id=?`, [visitId]);
      await this.queue.enqueueCheckOutNotification(visitId);
      return { visitId, status: 'CHECKED_OUT', badgeNo: v.badge_no, badgeHtml: '', hostNotified: true };
    });
  }

  /** Emergency roll-call (D9): single indexed read on the primary. */
  async rollCall(branchId: string, tenantId: string) {
    return this.ds.query(
      `SELECT p.visit_id, p.visitor_name, p.host_name, p.badge_no, p.since,
              0 AS accounted
       FROM presence p JOIN branches b ON b.id = p.branch_id
       WHERE p.branch_id = ? AND b.tenant_id = ? ORDER BY p.since`,
      [branchId, tenantId],
    );
  }

  private verifyQr(token: string): { visitId: string } | null {
    const parts = token.split('|');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const crypto = require('crypto');
    const expect = crypto.createHmac('sha256', process.env.QR_SIGNING_SECRET!).update(parts.slice(0, 3).join('|')).digest('base64url');
    if (expect !== parts[3] || Number(parts[2]) < Math.floor(Date.now() / 1000)) return null;
    return { visitId: parts[1] };
  }

  private renderBadge(name: string, company: string | null, host: string, badgeNo: string, until: Date): string {
    const escape = (value: string | null) => (value ?? '')
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `<!doctype html><html><head><style>
      .badge{width:320px;font-family:sans-serif;border:2px solid #0b3d91;padding:12px}
      .badge h2{margin:0 0 4px;color:#0b3d91}</style></head>
      <body><div class="badge"><h2>HAL — VISITOR</h2><b>${escape(name)}</b><br>${escape(company)}<br>Host: ${escape(host)}<br>
      Badge: ${badgeNo}<br>Valid until: ${new Date(until).toLocaleString()}</div></body></html>`;
  }
}
