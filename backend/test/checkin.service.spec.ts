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

  it.each(['PRE_REG', 'WALK_IN'])('rejects an unapproved %s group at the gate', async source => {
    tx.query.mockImplementation((sql: string) => sql.includes('FOR UPDATE')
      ? Promise.resolve([{
        id: 'v1', status: 'APPROVED', source, scheduled_end: new Date(Date.now() + 3600e3),
        tenant_id: 't1', branch_id: 'b1', visitor_id: 'vis1', host_user_id: 'h1',
        is_blacklisted: 0, full_name: 'Ravi Kumar', company: 'HAL', host_name: 'S. Gilbert', branch_name: 'Bengaluru HQ',
        no_of_persons: 2, group_companion_count: 1, approval_policy: 'APPROVER_ONLY', branch_approved: 0,
      }])
      : Promise.resolve([]));
    await expect(svc.performCheckIn('v1', 'gate1')).rejects.toMatchObject({
      status: 403, response: expect.objectContaining({ code: 'VISIT_NOT_APPROVED' }),
    });
  });

  it('rejects a group with a pending approval step regardless of policy', async () => {
    tx.query.mockImplementation((sql: string) => sql.includes('FOR UPDATE')
      ? Promise.resolve([{
        id: 'v1', status: 'INVITED', source: 'PRE_REG', scheduled_end: new Date(Date.now() + 3600e3),
        tenant_id: 't1', branch_id: 'b1', visitor_id: 'vis1', host_user_id: 'h1',
        is_blacklisted: 0, full_name: 'Ravi Kumar', company: 'HAL', host_name: 'S. Gilbert', branch_name: 'Bengaluru HQ',
        no_of_persons: 2, group_companion_count: 1, approval_policy: 'HOST_ONLY',
        branch_approved: 0, group_has_unapproved_step: 1,
      }])
      : Promise.resolve([]));
    await expect(svc.performCheckIn('v1', 'gate1')).rejects.toMatchObject({
      status: 403, response: expect.objectContaining({ code: 'VISIT_NOT_APPROVED' }),
    });
  });

  it('rejects more than six gadgets for one visitor', async () => {
    tx.query.mockImplementation((sql: string) => sql.includes('FOR UPDATE')
      ? Promise.resolve([{
        id: 'v1', status: 'APPROVED', source: 'PRE_REG', scheduled_end: new Date(Date.now() + 3600e3),
        tenant_id: 't1', branch_id: 'b1', visitor_id: 'vis1', host_user_id: 'h1',
        is_blacklisted: 0, full_name: 'Ravi Kumar', company: 'HAL', host_name: 'S. Gilbert', branch_name: 'Bengaluru HQ',
        no_of_persons: 1, group_companion_count: 0, approval_policy: 'HOST_ONLY',
        branch_approved: 1, group_has_unapproved_step: 0, declared_gadgets: [],
      }])
      : Promise.resolve([]));
    const gadgets = Array.from({ length: 7 }, (_, index) => ({
      name: 'Device ' + index, serialNumber: 'SN-' + index, personIndex: 0,
    }));
    await expect(svc.performCheckIn('v1', 'gate1', undefined, undefined, undefined, gadgets as any))
      .rejects.toThrow('At most six gadgets');
  });

  it('roll-call includes both registration sources without a source filter', async () => {
    const query = jest.fn().mockResolvedValue([
      { visit_id: 'walk-in-1', source: 'WALK_IN', persons: 1, accounted: 0 },
      { visit_id: 'pre-reg-1', source: 'PRE_REG', persons: 2, accounted: 0 },
    ]);
    const service = new CheckinService({ query } as any, queue as any);
    const rows = await service.rollCall('b1', 't1');
    expect(rows.map((row: any) => row.source)).toEqual(['WALK_IN', 'PRE_REG']);
    expect(query.mock.calls[0][0]).toContain('v.source AS source');
    expect(query.mock.calls[0][0]).not.toMatch(/v\.source\s*=/i);
  });

  it('rejects check-out when not checked in', async () => {
    tx.query.mockImplementation((sql: string) =>
      sql.includes('FOR UPDATE') ? Promise.resolve([{ status: 'APPROVED' }]) : Promise.resolve([]));
    await expect(svc.checkOut('v1')).rejects.toMatchObject({ status: 409 });
  });

  it('stores checkout and its notification in the same transaction', async () => {
    tx.query.mockResolvedValue([{ status: 'CHECKED_IN', badge_no: 'HAL-37' }]);
    expect(await svc.checkOut('v1')).toMatchObject({ status: 'CHECKED_OUT', badgeNo: 'HAL-37', hostNotified: true });
    expect(tx.query).toHaveBeenCalledWith('DELETE FROM presence WHERE visit_id=?', ['v1']);
    expect(queue.enqueueCheckOutNotification).toHaveBeenCalledWith('v1', tx);
  });

  it('fails check-in if the transactional notification cannot be stored', async () => {
    queue.enqueueCheckInNotification.mockRejectedValue(new Error('outbox unavailable'));
    await expect(svc.performCheckIn('v1', 'gate1')).rejects.toThrow('outbox unavailable');
    expect(queue.enqueueCheckInNotification).toHaveBeenCalledWith('v1', tx);
  });
});
