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
  async storeRefresh(hash: string, val: { userId: string; familyId: string; authVersion: number }) {
    return this.c.eval(`
      if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
      redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
      return 1
    `, 2, `rt:${hash}`, `rt-revoked:${val.familyId}`, JSON.stringify(val), 30 * 86400);
  }
  async consumeRefresh(hash: string): Promise<{ userId: string; familyId: string; authVersion: number } | 'reused' | null> {
    const value = await this.c.eval(`
      local token = redis.call('GET', KEYS[1])
      if not token then
        local family = redis.call('GET', KEYS[2])
        if not family then return false end
        redis.call('SET', 'rt-revoked:' .. family, '1', 'EX', ARGV[1])
        return 'reused'
      end
      local family = cjson.decode(token).familyId
      if redis.call('EXISTS', 'rt-revoked:' .. family) == 1 then return 'reused' end
      redis.call('DEL', KEYS[1])
      redis.call('SET', KEYS[2], family, 'EX', ARGV[1])
      return token
    `, 2, `rt:${hash}`, `rt-used:${hash}`, 30 * 86400);
    return typeof value === 'string' && value !== 'reused' ? JSON.parse(value) : value as 'reused' | null;
  }

  async loadRolePermissions(roleCode: string): Promise<Permission[]> {
    return ROLE_PERMISSIONS[roleCode] ?? [];
  }
}

@Global()
@Module({ providers: [RedisService], exports: [RedisService] })
export class RedisModule {}
