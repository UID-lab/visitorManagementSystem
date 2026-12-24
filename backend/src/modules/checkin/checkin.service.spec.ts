import { CheckinService } from './checkin.service';

describe('emergency roll-call muster checklist', () => {
  it('includes both Walk-In and Pre-registered visitors without a source filter', async () => {
    const query = jest.fn().mockResolvedValue([
      { visit_id: 'walk-in-1', visitor_name: 'Walk In', source: 'WALK_IN', accounted: 0 },
      { visit_id: 'pre-reg-1', visitor_name: 'Pre Registered', source: 'PRE_REG', accounted: 1 },
    ]);
    const service = new CheckinService({ query } as never, {} as never);

    const rows = await service.rollCall('branch-1', 'tenant-1');

    expect(rows.map((row: { source: string }) => row.source)).toEqual(['WALK_IN', 'PRE_REG']);
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain('v.source AS source');
    expect(sql).not.toMatch(/source\s*=/i);
    expect(sql).not.toMatch(/WALK_IN|PRE_REG/);
    expect(query.mock.calls[0][1]).toEqual(['branch-1', 'tenant-1']);
  });

  it('departures also include both registration sources', async () => {
    const query = jest.fn().mockResolvedValue([
      { visit_id: 'walk-in-1', source: 'WALK_IN' },
      { visit_id: 'pre-reg-1', source: 'PRE_REG' },
    ]);
    const service = new CheckinService({ query } as never, {} as never);

    const rows = await service.departures('branch-1', 'tenant-1');

    expect(rows.map((row: { source: string }) => row.source)).toEqual(['WALK_IN', 'PRE_REG']);
    expect(query.mock.calls[0][0]).not.toMatch(/source\s*=/i);
  });
});
