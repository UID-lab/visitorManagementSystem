jest.mock('../src/common/redis.module', () => ({ RedisService: class {} }));

import { AuthService } from '../src/modules/auth/auth.service';

/** Unit: refresh-token rotation + replay detection. */
describe('AuthService refresh rotation', () => {
  let auth: AuthService; let redis: any; let jwt: any;
  const tokens: Record<string, any> = {};

  beforeEach(() => {
    jwt = { signAsync: jest.fn().mockResolvedValue('at') };
    redis = {
      storeRefresh: jest.fn(async (h: string, v: any) => { tokens[h] = v; }),
      getRefresh: jest.fn(async (h: string) => tokens[h] ?? null),
      del: jest.fn(async (k: string) => { delete tokens[k.slice(3)]; }),
      get: jest.fn(), setex: jest.fn(),
    };
    const ds = { query: jest.fn().mockResolvedValueOnce([{ id: 'u1', tenantId: 't1' }]).mockResolvedValueOnce([]) };
    auth = new AuthService(jwt, redis, ds as any);
  });

  it('issues a new refresh token and consumes the old one', async () => {
    const first = await auth.issueTokens({ userId: 'u1', tenantId: 't1', roles: [] });
    const second = await auth.refresh(first.refreshToken);
    expect(second.refreshToken).not.toEqual(first.refreshToken);
    // Old token no longer valid
    await expect(auth.refresh(first.refreshToken)).rejects.toMatchObject({ status: 401 });
  });
});
