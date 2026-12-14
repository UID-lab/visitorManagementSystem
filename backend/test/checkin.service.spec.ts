jest.mock('../src/common/redis.module', () => ({ redisClient: { get: jest.fn() } }));

import { CheckinService } from '../src/modules/checkin/checkin.service';

/**
 * Unit tests — check-in gate rules (the most safety-critical path).
 * DataSource and Queue are mocked; the transaction callbacks execute inline.
 */
describe('CheckinService', () => {
  let svc: CheckinService;
  let db: any; let queue: any; let tx: any;

  beforeEach(() => {
    const visit = { id: 'v1', status: 'APPROVED', scheduled_end: new Date(Date.now() + 3600e3),
      tenant_id: 't1', branch_id: 'b1', visitor_id: 'vis1', host_user_id: 'h1',
      is_blacklisted: 0, full_name: 'Ravi Kumar', company: 'HAL', host_name: 'S. Gilbert', branch_name: 'Bengaluru HQ',
      emergency_mode: 0 };
    tx = {
      query: jest.fn().mockImplementation((sql: string, params: any[]) => {
        if (sql.includes('FOR UPDATE')) return Promise.resolve([visit]);
        return Promise.resolve([]);
      }),
    };
    db = { transaction: (fn: (em: any) => Promise<any>) => fn(tx) };
    queue = { enqueueCheckInNotification: jest.fn().mockResolvedValue('ok'), enqueueCheckOutNotification: jest.fn() };
    svc = new CheckinService(db as any, queue as any);
  });

  it('checks in an approved visit and returns a badge', async () => {
    const r = await svc.performCheckIn('v1', 'gate1');
    expect(r.status).toBe('CHECKED_IN');
    expect(r.badgeNo).toMatch(/-/);
    expect(r.badgeHtml).toContain('Ravi Kumar');
    expect(r.badgeHtml).toContain('Bengaluru HQ');
    expect(queue.enqueueCheckInNotification).toHaveBeenCalled();
  });

  it('rejects a blacklisted visitor', async () => {
    tx.query.mockImplementation((sql: string) =>
      sql.includes('FOR UPDATE')
        ? Promise.resolve([{ ...{}, is_blacklisted: 1, status: 'APPROVED' }])
        : Promise.resolve([]));
    await expect(svc.performCheckIn('v1', 'gate1')).rejects.toMatchObject({ status: 403 });
  });

  it('rejects check-out when not checked in', async () => {
    tx.query.mockImplementation((sql: string) =>
      sql.includes('FOR UPDATE') ? Promise.resolve([{ status: 'APPROVED' }]) : Promise.resolve([]));
    await expect(svc.checkOut('v1')).rejects.toMatchObject({ status: 409 });
  });

  it('keeps checkout committed if queue publication fails', async () => {
    tx.query.mockResolvedValue([{ status: 'CHECKED_IN', badge_no: 'HAL-37' }]);
    queue.enqueueCheckOutNotification.mockRejectedValue(new Error('sqs down'));
    const result = await svc.checkOut('v1');
    expect(result).toMatchObject({ status: 'CHECKED_OUT', badgeNo: 'HAL-37', hostNotified: false });
    expect(tx.query).toHaveBeenCalledWith('DELETE FROM presence WHERE visit_id=?', ['v1']);
  });

  it('keeps check-in successful even if the notification queue is down', async () => {
    queue.enqueueCheckInNotification = jest.fn().mockRejectedValue(new Error('sqs down'));
    const r = await svc.performCheckIn('v1', 'gate1');
    expect(r.status).toBe('CHECKED_IN');
    expect(r.hostNotified).toBe(false);
  });
});
