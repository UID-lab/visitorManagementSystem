import { DirectoryService } from './directory.service';

describe('visitor directory gadget mapping', () => {
  it('returns uploaded gadget pictures with the visit record', async () => {
    const gadgets = [
      { name: 'Laptop', serialNumber: 'LT-01', picture: 'data:image/jpeg;base64,ZmFrZQ==' },
      { name: 'Tablet', serialNumber: 'TB-02', picture: 'data:image/jpeg;base64,dGFibGV0' },
    ];
    const query = jest.fn()
      .mockResolvedValueOnce([{ total: 1, inside: 0, approved: 1, invited: 0 }])
      .mockResolvedValueOnce([{ id: 'visit-1', evidenceCount: 0, gadgetCount: 2, gadgetNames: '["Laptop","Tablet"]', gadgets: JSON.stringify(gadgets) }]);
    const service = new DirectoryService({ query } as any, {} as any);
    const result = await service.list({ tenantId: 'tenant-1', userId: 'admin-1', roles: [{ roleCode: 'SUPER_ADMIN', branchId: null }] } as any, 'branch-1');
    expect(result.rows[0].gadgets).toEqual(gadgets);
    expect(query.mock.calls[1][0]).toContain('v.declared_gadgets AS gadgets');
  });

  it('preserves Walk-In and Pre-registered source titles for the directory', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ total: 2, inside: 1, approved: 0, invited: 1 }])
      .mockResolvedValueOnce([
        { id: 'walk-in-1', source: 'WALK_IN', evidenceCount: 0, gadgetCount: 0, gadgetNames: null, gadgets: null },
        { id: 'pre-reg-1', source: 'PRE_REG', evidenceCount: 0, gadgetCount: 0, gadgetNames: null, gadgets: null },
      ]);
    const service = new DirectoryService({ query } as any, {} as any);
    const result = await service.list({ tenantId: 'tenant-1', userId: 'admin-1', roles: [{ roleCode: 'SUPER_ADMIN', branchId: null }] } as any, 'branch-1');
    expect(result.rows.map((row: any) => row.source)).toEqual(['WALK_IN', 'PRE_REG']);
    expect(query.mock.calls[1][0]).toContain('v.source');
  });
});
