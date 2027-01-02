import { ServiceUnavailableException } from '@nestjs/common';
import { createMailTransport } from '../src/common/mail/transport';
import { PasswordResetService } from '../src/modules/auth/password-reset.service';

jest.mock('argon2', () => ({ hash: jest.fn() }));
jest.mock('../src/common/redis.module', () => ({ redisClient: { set: jest.fn().mockResolvedValue('OK') } }));
jest.mock('../src/common/mail/transport', () => ({
  createMailTransport: jest.fn(), mailErrorDetails: (e:any)=>({code:e?.code??'SMTP_FAILURE'}), replyAddress: (a?: string) => a, verifiedSender: () => 'vms@example.test',
}));

const actor = { userId: 'admin', tenantId: 't1', roles: [{ roleCode: 'SUPER_ADMIN', branchId: null }] } as any;

function setup(sendMail: jest.Mock, existingStatus = 'PENDING_ADMIN_REVIEW') {
  jest.mocked(createMailTransport).mockReturnValue({ sendMail } as any);
  let inTransaction = false;
  const log: { sql: string; params: unknown[] }[] = [];
  const em = {
    query: jest.fn(async (sql: string, params: unknown[] = []) => {
      log.push({ sql, params });
      if (sql.includes('SELECT email FROM users')) return [{ email: 'admin@example.test' }];
      if (sql.includes('SELECT id, tenant_id, email FROM users')) return [{ id: 'u1', email: 'priya@example.test', tenant_id: 't1' }];
      if (sql.includes('FROM user_roles ur JOIN roles role')) return [{ roleCode: 'SUPER_ADMIN', branchId: null }];
      if (sql.includes('FROM users u')) return [{ id: 'u1', email: 'priya@example.test', tenant_id: 't1', fullName: 'Priya', mustChange: 0 }];
      if (sql.includes('SELECT status, expires_at FROM password_reset_requests')) return [{ status: existingStatus, expires_at: new Date(Date.now() + 60_000) }];
      if (sql.includes('SELECT status FROM password_reset_requests')) return [{ status: existingStatus }];
      if (sql.includes('MIN(branch_id)')) return [{ branch_id: 'b1' }];
      if (sql.includes('SELECT requested_at AS requestedAt')) return [{ requestedAt: new Date('2026-12-22T00:00:00.000Z') }];
      if (sql.includes('SELECT DISTINCT admin.email')) return [{ email: 'admin@example.test' }];
      return [];
    }),
  };
  const transaction = jest.fn(async (fn: any) => { inTransaction = true; try { return await fn(em); } finally { inTransaction = false; } });
  const db = { transaction, query: jest.fn(async (sql: string) => sql.includes('SELECT DISTINCT admin.email') ? [{ email: 'admin@example.test' }] : []) };
  return { service: new PasswordResetService(db as any), log, transaction, inTransaction: () => inTransaction };
}

describe('password reset link delivery', () => {
  beforeEach(() => { process.env.RESET_PUBLIC_ORIGIN = 'https://hatsoff.example.test'; });

  it('sends the greeting, one-time link and sign-off after the database commit', async () => {
    let sentInsideTransaction: boolean | undefined;
    const sendMail = jest.fn();
    const ctx = setup(sendMail);
    sendMail.mockImplementation(async () => { sentInsideTransaction = ctx.inTransaction(); return { accepted: ['priya@example.test'] }; });
    await expect(ctx.service.issue(actor, 'u1')).resolves.toEqual({ status: 'ISSUED' });
    expect(sentInsideTransaction).toBe(false);
    expect(sendMail.mock.calls[0][0].text).toMatch(/^Hi Priya,\n\nOpen this one-time link within 15 minutes:\n\nhttps:\/\/hatsoff\.example\.test\/set-password#[A-Za-z0-9_-]{43}\n\nThank you$/);
    expect(ctx.transaction).toHaveBeenCalledTimes(1);
  });

  it('reports the failure and withdraws the undelivered token so the request can be retried', async () => {
    const sendMail = jest.fn().mockRejectedValue(new Error('SES unavailable'));
    const ctx = setup(sendMail);
    await expect(ctx.service.issue(actor, 'u1')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(ctx.transaction).toHaveBeenCalledTimes(2);
    const restore = ctx.log.find(entry => entry.sql.includes('SET status=?,token_hash=NULL'));
    expect(restore?.params).toEqual(['PENDING_ADMIN_REVIEW', 'u1', expect.any(String)]);
    expect(ctx.log.some(entry => entry.sql.includes('SET must_change_password=? WHERE id=?') && entry.params[0] === false)).toBe(true);
  });

  it('queues a new admin review when an employee with a live welcome link requests a reset', async () => {
    const ctx = setup(jest.fn().mockResolvedValue({ accepted: ['priya@example.test'] }), 'ISSUED');
    await expect(ctx.service.request('priya@example.test')).resolves.toEqual({ message: 'Reset request submitted' });
    expect(ctx.log.some(entry => entry.sql.includes("status='PENDING_ADMIN_REVIEW'") &&
      entry.sql.includes('ON DUPLICATE KEY UPDATE'))).toBe(true);
  });

  it('includes the recorded request timestamp in the admin notification email', async () => {
    process.env.VISITOR_MAIL_FROM = 'no-reply@example.test';
    const sendMail = jest.fn().mockResolvedValue({ accepted: ['admin@example.test'] });
    const ctx = setup(sendMail, 'ISSUED');
    await expect(ctx.service.request('priya@example.test')).resolves.toEqual({ message: 'Reset request submitted' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(ctx.log.some(entry => entry.sql.includes('SELECT requested_at AS requestedAt'))).toBe(true);
    expect(sendMail.mock.calls[0][0].text).toContain('22 Dec 2026, 5:30 am IST');
  });

  it('treats a rejected recipient as a failure', async () => {
    const ctx = setup(jest.fn().mockResolvedValue({ accepted: [] }));
    await expect(ctx.service.issue(actor, 'u1')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
