import { Global, Injectable, Module } from '@nestjs/common';
import Redis from 'ioredis';
import { Permission } from './permissions';

// Shared singleton client (used by services that prefer direct access).
export const redisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

// Role → permission seeding (matches db/schema.sql role_permissions)
export const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  SUPER_ADMIN: ['visit.create', 'visit.read', 'visit.update', 'visit.approve', 'visitor.read',
    'visitor.create', 'visitor.blacklist', 'checkin.execute', 'checkout.execute', 'branch.manage',
    'branch.emergency.set', 'role.assign', 'report.read', 'report.send', 'visit.pre_register', 'visit.walk_in', 'presence.read', 'audit.read', 'screening.manage', 'employee.manage', 'visitor.directory'],
  BRANCH_ADMIN: ['visit.create', 'visit.read', 'visit.update', 'visit.approve', 'visitor.read',
    'visitor.create', 'visitor.blacklist', 'branch.manage', 'branch.emergency.set', 'role.assign',
    'report.read', 'report.send', 'presence.read', 'audit.read', 'screening.manage', 'employee.manage', 'checkin.execute', 'checkout.execute', 'visitor.directory'],
  APPROVER: ['visit.read', 'visit.approve', 'visitor.read'],
  SECURITY: ['visit.read', 'visitor.read', 'checkin.execute', 'checkout.execute', 'branch.emergency.set', 'presence.read', 'visitor.directory'],
  RECEPTION: ['visit.create', 'visit.read', 'visit.update', 'visitor.read', 'visitor.create',
    'visit.walk_in', 'visitor.directory'],
  HOST: ['visit.create', 'visit.read', 'visit.update', 'visit.approve', 'visitor.read', 'visit.pre_register'],
};

/**
 * Injectable Redis facade over the shared connection. Holds the session,
 * refresh-token, OTP, rate-limit, QR-revocation, and idempotency keys.
 */
@Injectable()
export class RedisService {
  private c = redisClient;

  get(key: string) { return this.c.get(key); }
  set(key: string, val: string) { return this.c.set(key, val); }
  setex(key: string, ttl: number, val: string) { return this.c.setex(key, ttl, val); }
  del(key: string) { return this.c.del(key); }
  sadd(key: string, ...vals: string[]) { return this.c.sadd(key, ...vals); }
  sismember(key: string, val: string) { return this.c.sismember(key, val); }

  // Refresh-token rotation store: tokenHash → {userId, familyId}, TTL 30 days.
  async storeRefresh(hash: string, val: object) { return this.c.setex(`rt:${hash}`, 30 * 86400, JSON.stringify(val)); }
  async getRefresh(hash: string) { const v = await this.c.get(`rt:${hash}`); return v ? JSON.parse(v) : null; }

  async loadRolePermissions(roleCode: string): Promise<Permission[]> {
    return ROLE_PERMISSIONS[roleCode] ?? [];
  }
}

@Global()
@Module({ providers: [RedisService], exports: [RedisService] })
export class RedisModule {}
