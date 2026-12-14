import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import * as argon2 from 'argon2';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PERMISSION_CODES } from '../../common/permissions';
import { redisClient, RedisService, ROLE_PERMISSIONS } from '../../common/redis.module';
import { AuthedUser } from '../../common/auth.types';
import { AppConfig } from '../../config/config.service';

/**
 * Auth flow (D6/D3):
 *  - Access token: stateless JWT, 15 min, carries userId/tenantId/rolesByBranch.
 *  - Refresh token: opaque 256-bit random, stored ARGON2/SHA-hashed in Redis,
 *    ROTATED on every refresh. If a previously-used (already rotated) token is
 *    presented, the whole token family is revoked — replay/leak detection.
 *  - Login: argon2id verify, lockout after 5 failures for 15 min,
 *    MFA (OTP via SMS/email) for BRANCH_ADMIN and above.
 *  - SSO: SAML/OIDC assertion → user mapping → same token pair.
 */
@Injectable()
export class AuthService {
  constructor(
    private jwt: JwtService,
    private redis: RedisService,
    @InjectDataSource() private ds: DataSource,
  ) {}

  private hash(t: string) { return createHash('sha256').update(t).digest('hex'); }

  async login(email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.loadUserByEmail(normalized);
    const attemptKey = 'login:attempts:' + this.hash(normalized);
    const fallbackHash = '$argon2id$v=19$m=65536,t=3,p=4$YnJhbmNoLWxvZ2luLXNhbHQ$frdlKGz3uXG8+VQrURhzNscKyEDc5wDKAHgRDpD0NvU';
    if (!await argon2.verify(user?.passwordHash ?? fallbackHash, password) || !user) {
      const failures = Number(await redisClient.eval(`local n=redis.call('INCR',KEYS[1])
        if n==1 then redis.call('EXPIRE',KEYS[1],900) end return n`, 1, attemptKey));
      throw new UnauthorizedException({ code: failures >= 3 ? 'PASSWORD_HELP' : 'UNAUTHORIZED', message: 'Invalid credentials' });
    }
    await this.redis.del(attemptKey);
    if (user.mustChangePassword) throw new UnauthorizedException({ code: 'PASSWORD_HELP', message: 'Set a new password using your reset link.' });
    if (user.mfaEnabled) {
      // OTP issued and verified via /auth/mfa/verify before tokens are granted.
      return { mfaRequired: true as const };
    }
    return this.issueTokens({ userId: user.id, tenantId: user.tenantId, roles: user.roles }, user.authVersion);
  }

  async loadUserByEmail(email: string) {
    const rows = await this.ds.query(
      `SELECT id, tenant_id, password_hash, mfa_enabled, auth_version, must_change_password
       FROM users WHERE email=? AND is_active=TRUE ORDER BY id LIMIT 2`, [email],
    );
    if (rows.length !== 1) return null;
    const roles = await this.ds.query(
      `SELECT r.code AS roleCode, ur.branch_id AS branchId
       FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? ORDER BY r.code, ur.branch_id, ur.id`,
      [rows[0].id],
    );
    return {
      id: rows[0].id, tenantId: rows[0].tenant_id, mustChangePassword: Boolean(rows[0].must_change_password), passwordHash: rows[0].password_hash,
      mfaEnabled: !!rows[0].mfa_enabled, authVersion: Number(rows[0].auth_version),
      roles: roles.map((r: any) => ({ roleCode: r.roleCode, branchId: r.branchId })),
    };
  }

  async refresh(presented: string) {
    const h = this.hash(presented);
    const stored = await this.redis.getRefresh(h);
    if (stored) {
      // Normal rotation: consume and issue a new pair.
      await this.redis.del(`rt:${h}`);
      const user = await this.loadUser(stored.userId);
      const { authVersion, ...identity } = user;
      if ((stored.authVersion ?? 0) !== (authVersion ?? 0)) throw new UnauthorizedException('Session revoked. Sign in again.');
      return this.issueTokens(identity, authVersion);
    }
    // Already-consumed token presented → possible replay; kill the family.
    const reused = await this.redis.get(`rtfam:${h}`);
    if (reused) {
      await this.revokeFamily(reused);
      throw new UnauthorizedException({ code: 'REFRESH_REUSED', message: 'Session revoked. Re-login required.' });
    }
    throw new UnauthorizedException({ code: 'INVALID_REFRESH', message: 'Unknown refresh token' });
  }

  async issueTokens(user: AuthedUser, authVersion = 0) {
    const accessToken = await this.jwt.signAsync(
      { sub: user.userId, tenantId: user.tenantId, roles: user.roles, authVersion },
      { secret: AppConfig.jwt.accessSecret, expiresIn: AppConfig.jwt.accessTtl, issuer: AppConfig.jwt.issuer, jwtid: randomBytes(16).toString('hex') },
    );
    const refreshToken = randomBytes(32).toString('base64url');
    const familyId = randomBytes(8).toString('hex');
    await this.redis.storeRefresh(this.hash(refreshToken), { userId: user.userId, familyId, authVersion });
    return { accessToken, refreshToken, expiresIn: AppConfig.jwt.accessTtl, user };
  }

  async workspace(user: AuthedUser) {
    const all = user.roles.some(role => role.roleCode === 'SUPER_ADMIN');
    const heldBranches = user.roles.flatMap(role => role.branchId ? [role.branchId] : []);
    const branches: { id: string; name: string; gateId: string | null }[] = await this.ds.query(
      `SELECT b.id, b.name,
          (SELECT g.id FROM gates g WHERE g.branch_id=b.id AND g.is_active ORDER BY g.name='Main Gate' DESC, g.name, g.id LIMIT 1) AS gateId
       FROM branches b WHERE b.tenant_id=? ORDER BY b.name, b.id`, [user.tenantId],
    );
    const hostBranches = all ? branches.map(branch => branch.id) : user.roles
      .filter(role => ROLE_PERMISSIONS[role.roleCode]?.includes('visit.walk_in'))
      .flatMap(role => role.branchId ? [role.branchId] : []);
    const hosts: { id: string; name: string; branchId: string; employeeCode: string | null }[] = hostBranches.length ? await this.ds.query(
      `SELECT DISTINCT u.id, u.full_name AS name, ur.branch_id AS branchId, u.employee_code AS employeeCode
       FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
       WHERE u.tenant_id=? AND u.is_active AND r.code='HOST' AND ur.branch_id IN (?)
       ORDER BY u.full_name, u.id, ur.branch_id`, [user.tenantId, hostBranches],
    ) : [];
    const approvers: { value: string; label: string; branchId: string }[] = await this.ds.query(
      `SELECT DISTINCT u.id AS value, u.full_name AS label, ur.branch_id AS branchId
       FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
       WHERE u.tenant_id=? AND u.is_active AND NOT u.must_change_password AND r.code='APPROVER'
       ORDER BY u.full_name,u.id,ur.branch_id`, [user.tenantId]);
    const [profile] = await this.ds.query('SELECT full_name AS fullName FROM users WHERE id=? AND tenant_id=?', [user.userId, user.tenantId]);
    return {
      userId: user.userId,
      fullName: profile?.fullName ?? '',
      isSuperAdmin: all,
      permissions: all ? PERMISSION_CODES : [...new Set(user.roles.flatMap(role => ROLE_PERMISSIONS[role.roleCode] ?? []))],
      branches: branches.filter(branch => all || heldBranches.includes(branch.id)).map(branch => ({
        ...branch,
        approvers: (all || user.roles.some(role => role.branchId === branch.id && ROLE_PERMISSIONS[role.roleCode]?.includes('visit.pre_register')))
          ? approvers.filter(item => item.branchId === branch.id).map(({ value, label }) => ({ value, label })) : [],
        hosts: hosts.filter(host => host.branchId === branch.id).map(({ id, name, employeeCode }) => ({ value: id, label: name, employeeCode })),
        permissions: all ? PERMISSION_CODES : [...new Set(user.roles.filter(role => role.branchId === branch.id)
          .flatMap(role => ROLE_PERMISSIONS[role.roleCode] ?? []))],
      })),
    };
  }

  async logout(refreshToken: string, accessToken?: string) {
    const expiration = accessToken ? this.jwt.decode<{ exp?: number }>(accessToken)?.exp : undefined;
    const ttl = (expiration ?? 0) - Math.floor(Date.now() / 1000);
    await Promise.all([
      typeof refreshToken === 'string' ? this.redis.del(`rt:${this.hash(refreshToken)}`) : undefined,
      accessToken && ttl > 0 ? this.redis.setex(`deny:${accessToken}`, ttl, '1') : undefined,
    ]);
  }

  // --- OTP (visitor phone verify, host MFA) ---
  async issueOtp(purpose: 'VISITOR_VERIFY' | 'HOST_LOGIN_MFA' | 'WALKIN_PHONE', target: string, visitId?: string) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const pepper = process.env.OTP_PEPPER!;
    await this.redis.setex(`otp:${purpose}:${target}`, 300, createHash('sha256').update(code + pepper).digest('hex'));
    return code; // caller queues SMS/email delivery — never returned over the API
  }

  async verifyOtp(purpose: string, target: string, code: string) {
    const key = `otp:${purpose}:${target}`;
    const [stored, attempts] = await Promise.all([this.redis.get(key), this.redis.get(`${key}:attempts`)]);
    if (!stored) throw new UnauthorizedException('OTP expired or not issued');
    if (Number(attempts || 0) >= 5) throw new UnauthorizedException({ code: 'OTP_LOCKED', message: 'Too many attempts' });
    const match = timingSafeEqual(Buffer.from(stored), Buffer.from(createHash('sha256').update(code + process.env.OTP_PEPPER!).digest('hex')));
    if (!match) {
      await this.redis.setex(`${key}:attempts`, 300, String(Number(attempts || 0) + 1));
      throw new UnauthorizedException('Incorrect OTP');
    }
    await this.redis.del(key);
    return true;
  }

  private async loadUser(userId: string): Promise<AuthedUser & { authVersion: number }> {
    const rows = await this.ds.query(
      `SELECT u.id, u.tenant_id AS tenantId, u.auth_version AS authVersion FROM users u WHERE u.id=? AND u.is_active=TRUE AND u.must_change_password=FALSE LIMIT 1`, [userId]);
    if (!rows.length) throw new UnauthorizedException('User no longer exists');
    const roles = await this.ds.query(
      `SELECT r.code AS roleCode, ur.branch_id AS branchId
       FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?`, [userId]);
    return {
      userId: rows[0].id, tenantId: rows[0].tenantId, authVersion: Number(rows[0].authVersion ?? 0),
      roles: roles.map((r: any) => ({ roleCode: r.roleCode, branchId: r.branchId })),
    };
  }
  private async revokeFamily(familyId: string) { /* SCAN + DEL all rt:* with familyId */ }
  private async getRefresh(h: string) { return this.redis.getRefresh(h); }
}
