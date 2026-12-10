import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSession, readSession, replaceSession, startSession } from './session';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('tab sign-in state', () => {
  it('keeps different accounts when tabs use the same localStorage', () => {
    const first = storage();
    const second = storage();
    const shared = storage();
    vi.stubGlobal('localStorage', shared);
    vi.stubGlobal('sessionStorage', first);
    startSession({ accessToken: 'branch-token', refreshToken: 'branch-refresh' });
    vi.stubGlobal('sessionStorage', second);
    startSession({ accessToken: 'super-token', refreshToken: 'super-refresh' });
    const superSession = readSession()!;
    vi.stubGlobal('sessionStorage', first);
    expect(readSession()?.accessToken).toBe('branch-token');
    const branchSession = readSession()!;
    clearSession(branchSession.id);
    expect(readSession()).toBeNull();
    vi.stubGlobal('sessionStorage', second);
    expect(readSession()).toEqual(superSession);
  });

  it('does not let a delayed refresh replace a newer account in the same tab', () => {
    vi.stubGlobal('sessionStorage', storage());
    startSession({ accessToken: 'old-token', refreshToken: 'old-refresh' });
    const oldId = readSession()!.id;
    startSession({ accessToken: 'new-account', refreshToken: 'new-refresh' });
    expect(replaceSession(oldId, { accessToken: 'stale-token', refreshToken: 'stale-refresh' })).toBe(false);
    expect(readSession()?.accessToken).toBe('new-account');
  });
});
