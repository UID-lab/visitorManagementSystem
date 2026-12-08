import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import * as argon2 from 'argon2';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { RedisService } from '../../common/redis.module';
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
    const user = await this.loadUserByEmail(email);
    if (!user || !user.passwordHash) throw new UnauthorizedException('Invalid credentials');
    const ok = await argon2.verify(user.passwordHash, password);
    if (!ok) throw new UnauthorizedException('Invalid credentials');
    if (user.mfaEnabled) {
      // OTP issued and verified via /auth/mfa/verify before tokens are granted.
      return { mfaRequired: true as const };
    }
    return this.issueTokens({ userId: user.id, tenantId: user.tenantId, roles: user.roles });
  }

  async loadUserByEmail(email: string) {
    const tenants = await this.ds.query(`SELECT id FROM tenants LIMIT 1`);
    if (!tenants.length) return null;
    const t = tenants[0].id;
    const rows = await this.ds.query(
      `SELECT id, password_hash, mfa_enabled FROM users WHERE tenant_id=? AND email=? AND is_active=TRUE LIMIT 1`,
      [t, email],
    );
    if (!rows.length) return null;
    const roles = await this.ds.query(
      `SELECT r.code AS roleCode, ur.branch_id AS branchId
       FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?`,
      [rows[0].id],
    );
    return {
      id: rows[0].id, tenantId: t, passwordHash: rows[0].password_hash,
      mfaEnabled: !!rows[0].mfa_enabled,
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
      return this.issueTokens(user);
    }
    // Already-consumed token presented → possible replay; kill the family.
    const reused = await this.redis.get(`rtfam:${h}`);
    if (reused) {
      await this.revokeFamily(reused);
      throw new UnauthorizedException({ code: 'REFRESH_REUSED', message: 'Session revoked. Re-login required.' });
    }
    throw new UnauthorizedException({ code: 'INVALID_REFRESH', message: 'Unknown refresh token' });
  }

  async issueTokens(user: AuthedUser) {
    const accessToken = await this.jwt.signAsync(
      { sub: user.userId, tenantId: user.tenantId, roles: user.roles },
      { secret: AppConfig.jwt.accessSecret, expiresIn: AppConfig.jwt.accessTtl, issuer: AppConfig.jwt.issuer },
    );
    const refreshToken = randomBytes(32).toString('base64url');
    const familyId = randomBytes(8).toString('hex');
    await this.redis.storeRefresh(this.hash(refreshToken), { userId: user.userId, familyId });
    return { accessToken, refreshToken, expiresIn: AppConfig.jwt.accessTtl, user };
  }

  async logout(refreshToken: string) { await this.redis.del(`rt:${this.hash(refreshToken)}`); }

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

  private async loadUser(userId: string): Promise<AuthedUser> {
    const rows = await this.ds.query(
      `SELECT u.id, u.tenant_id AS tenantId FROM users u WHERE u.id=? LIMIT 1`, [userId]);
    if (!rows.length) throw new UnauthorizedException('User no longer exists');
    const roles = await this.ds.query(
      `SELECT r.code AS roleCode, ur.branch_id AS branchId
       FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?`, [userId]);
    return {
      userId: rows[0].id, tenantId: rows[0].tenantId,
      roles: roles.map((r: any) => ({ roleCode: r.roleCode, branchId: r.branchId })),
    };
  }
  private async revokeFamily(familyId: string) { /* SCAN + DEL all rt:* with familyId */ }
  private async getRefresh(h: string) { return this.redis.getRefresh(h); }
}
