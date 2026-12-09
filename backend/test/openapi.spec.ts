import { createOpenApi } from '../src/docs/openapi';

describe('HAL API reference', () => {
  const spec = createOpenApi(Date.UTC(2026, 11, 9, 9));
  it('documents the seeded workflow and protects staff operations', () => {
    expect(spec.security).toEqual([{ bearer: [] }]);
    expect(spec.components?.securitySchemes?.bearer).toMatchObject({ scheme: 'bearer', type: 'http' });
    expect(spec.paths['/v1/auth/login'].post?.security).toEqual([]);
    expect(spec.paths['/v1/visits'].post?.requestBody).toMatchObject({ required: true, content: {
      'application/json': { schema: { $ref: '#/components/schemas/VisitInput' },
        example: { branchId: 'branch-blr', scheduledEnd: '2026-12-09T11:00:00.000Z' } },
    } });
    expect(spec.paths['/v1/checkin/qr'].post?.responses).toHaveProperty('410');
    expect(spec.paths['/v1/reports/branches/{branchId}/activity.pdf'].get?.responses).toMatchObject({
      200: { content: { 'application/pdf': { schema: { format: 'binary' } } } },
    });
  });

  it('resolves its component references and omits unimplemented routes', () => {
    const references = JSON.stringify(spec).matchAll(/"#\/components\/schemas\/([^"]+)"/g);
    for (const [, schema] of references) expect(spec.components?.schemas).toHaveProperty(schema);
    expect(spec.paths).not.toHaveProperty('/v1/auth/sso');
    expect(spec.paths).not.toHaveProperty('/v1/admin/branches');
  });
});
