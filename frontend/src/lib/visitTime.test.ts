import { describe, expect, it } from 'vitest';
import { isPastVisitTime, minuteFloor, visitTime } from './visitTime';

describe('visit scheduling', () => {
  const now = +new Date(2026, 11, 13, 9, 42, 35);
  it('uses the current minute as the lower bound', () => {
    expect(minuteFloor(now)).toBe(+visitTime('2026-12-13', '09:42'));
    expect(isPastVisitTime('2026-12-13', '09:41', now)).toBe(true);
    expect(isPastVisitTime('2026-12-13', '09:42', now)).toBe(false);
  });

  it('rejects dates before today and allows future mornings', () => {
    expect(isPastVisitTime('2026-12-12', '23:59', now)).toBe(true);
    expect(isPastVisitTime('2026-12-14', '00:00', now)).toBe(false);
  });
});
