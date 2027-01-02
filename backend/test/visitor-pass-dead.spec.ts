import { createMailTransport } from '../src/common/mail/transport';
import { logger } from '../src/common/logger';
import { runVisitorPassDelivery } from '../src/modules/queue/pass-email';

jest.mock('../src/common/mail/transport', () => ({ createMailTransport: jest.fn(), mailErrorDetails: (e:any)=>({code:e?.code??'SMTP_FAILURE'}), verifiedSender: () => 'vms@example.test', replyAddress: (a?: string) => a }));
jest.mock('../src/common/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock('../src/modules/checkin/pass-token', () => ({ signPass: () => 'signed-token' }));

async function runOnce(attempts: number) {
  jest.mocked(createMailTransport).mockReturnValue({ sendMail: jest.fn().mockRejectedValue(Object.assign(new Error('boom'), { code: 'ETIMEDOUT' })) } as any);
  const controller = new AbortController();
  const updates: unknown[][] = [];
  const em = {
    query: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM notifications')) return [{ id: 'n1', recipient: 'v@example.test', template: 'VISITOR_PASS_confirmed', visitId: 'visit-1', attempts }];
      if (sql.includes('FROM visits v')) return [{ status: 'APPROVED', starts: new Date(), ends: new Date(Date.now() + 3600e3), visitor: 'V', host: 'H', hostEmail: 'h@example.test', branch: 'Bengaluru', timezone: 'Asia/Kolkata' }];
      if (sql.startsWith('UPDATE notifications')) { updates.push(params); controller.abort(); }
      return [];
    }),
  };
  await runVisitorPassDelivery({ transaction: async (fn: any) => fn(em) } as any, controller.signal);
  return updates;
}

describe('visitor pass DEAD visibility', () => {
  beforeEach(() => jest.clearAllMocks());

  it('logs a structured error when a pass reaches DEAD', async () => {
    const [update] = await runOnce(4);
    expect(update[0]).toBe('DEAD');
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({
      event: 'visitor_pass.dead', notificationId: 'n1', visitId: 'visit-1', attempts: 5, code: 'ETIMEDOUT',
    }), 'visitor_pass.delivery_dead');
  });

  it('keeps retrying (FAILED) without raising the alarm before the last attempt', async () => {
    const [update] = await runOnce(1);
    expect(update[0]).toBe('FAILED');
    expect(logger.error).not.toHaveBeenCalled();
  });
});
