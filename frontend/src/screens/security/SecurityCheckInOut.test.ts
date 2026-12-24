import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Gate operations entry actions', () => {
  it('keeps Start QR scan as the only pass-entry action', () => {
    const source = readFileSync(new URL('./SecurityCheckInOut.tsx', import.meta.url), 'utf8');

    expect(source).toContain("'Start QR scan'");
    expect(source).not.toMatch(/paste[^<]{0,40}token/i);
    expect(source).not.toMatch(/review pass|enter token|manual token/i);
    expect(source).not.toMatch(/<input[^>]+(?:qr|token)/i);
  });
});
