import { Settings } from 'luxon';
import { createMailTransport } from '../src/common/mail/transport';
import { ReportsService, reportPeriod } from '../src/modules/reports/reports.service';

jest.mock('../src/common/mail/transport', () => ({ createMailTransport: jest.fn(), mailConfigured: () => true, mailErrorDetails: (e: any) => ({ code: e?.code ?? 'SMTP_FAILURE' }) }));

// "Now" is 2026-12-18 10:30 IST, so yesterday is 2026-12-17.
const realNow = Settings.now;
beforeAll(() => { Settings.now = () => Date.parse('2026-12-18T05:00:00Z'); });
afterAll(() => { Settings.now = realNow; });

// One visit per day, 10 → 17 December, each at noon IST.
const visits = Array.from({ length: 8 }, (_, index) => {
  const day = 10 + index;
  const start = new Date(`2026-12-${day}T06:30:00Z`);
  return { division: 'Ops', status: 'CHECKED_OUT', checkedIn: start, checkedOut: start, scheduledEnd: start, start };
});

function setup() {
  const sendMail = jest.fn().mockResolvedValue({ accepted: ['admin@example.test'] });
  jest.mocked(createMailTransport).mockReturnValue({ sendMail } as any);
  const writes: unknown[][] = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    if (sql.includes('FROM visits')) { const [, , from, to] = params; return visits.filter(v => v.start >= from && v.start < to); }
    if (sql.includes('JOIN user_roles ur')) return [{ email: 'admin@example.test' }];
    if (sql.includes('GET_LOCK')) return [{ acquired: 1 }];
    if (sql.includes('INSERT INTO daily_report_deliveries')) writes.push(params);
    return [];
  });
  const db = { query, createQueryRunner: () => ({ connect: async () => undefined, query, release: async () => undefined }) };
  return { sendMail, writes, service: new ReportsService(db as any) };
}
const branch = { id: 'b1', name: 'Bengaluru', tenantId: 't1' };

describe('weekly report', () => {
  it('covers the seven complete days ending yesterday, while daily stays at one day', () => {
    expect(reportPeriod('daily')).toEqual({ from: '2026-12-17', to: '2026-12-17' });
    expect(reportPeriod('weekly')).toEqual({ from: '2026-12-11', to: '2026-12-17' });
  });

  it('aggregates 7 days of data for weekly but only yesterday for daily', async () => {
    const { sendMail, service } = setup();
    await service.sendDaily(branch, false);
    await service.sendWeekly(branch, false);
    const [daily, weekly] = sendMail.mock.calls.map(call => call[0]);
    expect(daily.text).toContain('2026-12-17 (Asia/Kolkata)');
    expect(daily.text).toContain('Visits: 1 ');
    expect(daily.subject).toContain('daily report');
    expect(weekly.text).toContain('2026-12-11 to 2026-12-17 (Asia/Kolkata)');
    expect(weekly.text).toContain('Visits: 7 ');
    expect(weekly.subject).toContain('weekly report');
    expect(weekly.text).not.toEqual(daily.text);
  });

  it('records scheduled weekly deliveries under their own key so they never collide with daily ones', async () => {
    const { writes, service } = setup();
    await (service as any).deliver('daily', 'branch:b1', [branch], false, false);
    await (service as any).deliver('weekly', 'branch:b1', [branch], false, false);
    expect(writes).toEqual([['branch:b1', '2026-12-17'], ['weekly:branch:b1', '2026-12-17']]);
  });

  it('does not report sent when the provider rejects every recipient', async () => {
    const { sendMail, service, writes } = setup();
    sendMail.mockResolvedValue({ accepted: [], rejected: ['admin@example.test'] });
    await expect(service.sendWeekly(branch, false)).rejects.toThrow('rejected');
    expect(writes).toEqual([]);
  });
});
