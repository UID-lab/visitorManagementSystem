import { signPass, verifyPass } from '../src/modules/checkin/pass-token';

describe('QR pass', () => {
  const at = Date.UTC(2026, 11, 9);
  it('accepts a generated pass from a scan, clipboard and URL', () => {
    const token = signPass('visit-123', new Date(at));
    for (const value of [token, ' ' + token + '\n', 'https://vms.example/pass?token=' + encodeURIComponent(token)]) {
      expect(verifyPass(value, at)).toEqual({ visitId: 'visit-123' });
    }
  });

  it('rejects malformed, expired and modified passes', () => {
    const token = signPass('visit-123', new Date(at));
    expect(verifyPass(token, at + 6 * 3600_000)).toBeNull();
    expect(verifyPass(token.replace('visit-123', 'visit-124'), at)).toBeNull();
    expect(verifyPass(token.replace(/\|\d+\|/, '|not-a-date|'), at)).toBeNull();
    expect(verifyPass(undefined, at)).toBeNull();
  });
});
