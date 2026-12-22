import { describe, expect, it } from 'vitest';
import { formatDashboardDate } from './dashboardDate';
describe('formatDashboardDate', () => {
  it('formats ISO calendar dates as DD-MM-YY without timezone shifting', () => {
    expect(formatDashboardDate('2026-12-21')).toBe('21-12-26');
  });
  it('formats timestamps and leaves invalid values readable', () => {
    expect(formatDashboardDate('2026-12-22T00:00:00')).toBe('22-12-26');
    expect(formatDashboardDate('not-a-date')).toBe('not-a-date');
  });
});
