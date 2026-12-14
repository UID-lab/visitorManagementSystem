import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DateTime } from 'luxon';
import { createTransport } from 'nodemailer';
import { DataSource } from 'typeorm';

const zone = process.env.WEEKLY_REPORT_TIMEZONE || 'Asia/Kolkata';
const cron = process.env.DAILY_REPORT_CRON || process.env.WEEKLY_REPORT_CRON || '0 9 * * *';
const normalizeDivision = (value?: string) => value?.trim() || undefined;

type Branch = { id: string; name: string; tenantId: string };
type Counts = { total: number; checkIns: number; checkOuts: number; inside: number; pending: number; overstays: number };
type VisitRow = { division: string | null; status: string; checkedIn: Date | null; checkedOut: Date | null; scheduledEnd: Date };
const emptyCounts = (): Counts => ({ total: 0, checkIns: 0, checkOuts: 0, inside: 0, pending: 0, overstays: 0 });

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(private readonly db: DataSource) {}

  async branch(branchId: string, tenantId: string): Promise<Branch> {
    const [branch] = await this.db.query(
      'SELECT id, name, tenant_id AS tenantId FROM branches WHERE id=? AND tenant_id=?', [branchId, tenantId],
    );
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }

  async activity(branch: Branch, from: string, to: string, rawDivision?: string) {
    const start = DateTime.fromISO(from, { zone }).startOf('day');
    const finish = DateTime.fromISO(to, { zone }).startOf('day').plus({ days: 1 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
      !start.isValid || !finish.isValid || finish <= start || finish.diff(start, 'days').days > 93) {
      throw new BadRequestException('Choose a valid date range of up to 93 days');
    }
    const division = normalizeDivision(rawDivision);
    if (division && division.length > 120) throw new BadRequestException('Division/Department is too long');
    const rows: VisitRow[] = await this.db.query(
      `SELECT visitor_division AS division, status, checked_in_at AS checkedIn,
              checked_out_at AS checkedOut, scheduled_end AS scheduledEnd
       FROM visits WHERE tenant_id=? AND branch_id=? AND scheduled_start>=? AND scheduled_start<?
       ${division ? 'AND visitor_division=?' : ''}`,
      [branch.tenantId, branch.id, start.toJSDate(), finish.toJSDate(), ...(division ? [division] : [])],
    );

    const totals = emptyCounts();
    const divisions = new Map<string | null, Counts>();
    const days = new Map<string, number>();
    const hours = Array<number>(24).fill(0);
    const now = Date.now();
    for (const row of rows) {
      const byDivision = divisions.get(row.division) ?? emptyCounts();
      divisions.set(row.division, byDivision);
      for (const counts of [totals, byDivision]) {
        counts.total++;
        if (row.checkedIn) counts.checkIns++;
        if (row.checkedOut) counts.checkOuts++;
        if (row.status === 'PENDING_APPROVAL') counts.pending++;
        if (row.status === 'CHECKED_IN') {
          counts.inside++;
          if (row.scheduledEnd.getTime() < now) counts.overstays++;
        }
      }
      if (row.checkedIn) {
        const local = DateTime.fromJSDate(row.checkedIn, { zone });
        const day = local.toISODate()!;
        days.set(day, (days.get(day) ?? 0) + 1);
        hours[local.hour]++;
      }
    }
    return { branch, from, to, timezone: zone, ...totals,
      byDay: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, checkins]) => ({ day, checkins })),
      byHour: hours.map((checkins, index) => ({ hour: `${String(index).padStart(2, '0')}:00`, checkins })),
      byDivision: [...divisions].sort(([a], [b]) => (a ?? '').localeCompare(b ?? '')).map(([division, counts]) => ({ division, ...counts })),
    };
  }

  csv(report: Awaited<ReturnType<ReportsService['activity']>>) {
    const cell = (value: string) => `"${(/^[=+@\-\t\r]/.test(value) ? "'" + value : value).replaceAll('"', '""')}"`;
    return ['Division/Department,Visits,Check-ins,Checkouts,Inside,Pending,Overstays',
      ...report.byDivision.map(row => [cell(row.division ?? 'Unspecified'), row.total, row.checkIns,
        row.checkOuts, row.inside, row.pending, row.overstays].join(','))].join('\r\n');
  }

  @Cron(cron, { timeZone: zone, name: 'daily-branch-reports' })
  async deliverScheduled() {
    if (!process.env.SMTP_URL) return;
    const branches: Branch[] = await this.db.query('SELECT id, name, tenant_id AS tenantId FROM branches ORDER BY name, id');
    const deliver = async (scope: string, group: Branch[], tenantWide: boolean) => {
      try { await this.deliver(scope, group, tenantWide, false); }
      catch (error) { this.logger.error(`Daily report failed for ${scope}`, (error as Error).message); }
    };
    const tenants = new Map<string, Branch[]>();
    for (const branch of branches) {
      const group = tenants.get(branch.tenantId) ?? [];
      group.push(branch);
      tenants.set(branch.tenantId, group);
    }
    for (const branch of branches) await deliver(`branch:${branch.id}`, [branch], false);
    for (const [tenant, group] of tenants) await deliver(`tenant:${tenant}`, group, true);
  }

  async sendDaily(branch: Branch, tenantWide: boolean) {
    const branches: Branch[] = tenantWide
      ? await this.db.query('SELECT id, name, tenant_id AS tenantId FROM branches WHERE tenant_id=? ORDER BY name, id', [branch.tenantId])
      : [branch];
    const scope = tenantWide ? `tenant:${branch.tenantId}` : `branch:${branch.id}`;
    return this.deliver(scope, branches, tenantWide, true);
  }

  private async deliver(scope: string, branches: Branch[], tenantWide: boolean, manual: boolean) {
    const smtp = process.env.SMTP_URL;
    if (!smtp) throw new ServiceUnavailableException('SMTP is not configured');
    const branch = branches[0];
    const period = DateTime.now().setZone(zone).minus({ days: 1 }).toISODate()!;
    const recipients: { email: string }[] = await this.db.query(
      `SELECT DISTINCT u.email FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
       WHERE u.tenant_id=? AND u.is_active=TRUE AND u.email<>''
       AND r.code=? ${tenantWide ? '' : "AND ur.branch_id=? AND NOT EXISTS (SELECT 1 FROM user_roles sr JOIN roles rr ON rr.id=sr.role_id WHERE sr.user_id=u.id AND rr.code='SUPER_ADMIN')"}`,
      tenantWide ? [branch.tenantId, 'SUPER_ADMIN'] : [branch.tenantId, 'BRANCH_ADMIN', branch.id],
    );
    if (!recipients.length) return { sent: false, reason: 'No active administrators in this report scope' };

    const runner = this.db.createQueryRunner('master');
    await runner.connect();
    const lock = `daily:${scope}`;
    try {
      const [{ acquired }] = await runner.query('SELECT GET_LOCK(?, 0) AS acquired', [lock]);
      if (!acquired) return { sent: false, reason: 'Report delivery already running' };
      if (!manual && (await runner.query(
        'SELECT 1 FROM daily_report_deliveries WHERE scope_key=? AND period_end=?', [scope, period],
      )).length) return { sent: false, reason: 'Scheduled report already sent' };

      const reports = await Promise.all(branches.map(item => this.activity(item, period, period)));
      await createTransport({ url: smtp, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 }).sendMail({
        from: process.env.REPORTS_FROM || 'reports@hal.example.com',
        bcc: recipients.map(item => item.email),
        subject: `Hatsoff VMS daily report · ${tenantWide ? 'All branches' : branch.name}${manual ? ' (manual)' : ''}`,
        text: [`${period} (${zone})`, ...reports.map(report =>
          `${report.branch.name} — Visits: ${report.total} · Check-ins: ${report.checkIns} · Checkouts: ${report.checkOuts} · Pending: ${report.pending} · Overstays: ${report.overstays}`)].join('\n'),
        attachments: reports.map(report => ({
          filename: `${report.branch.id}-visitor-statistics.csv`, content: this.csv(report), contentType: 'text/csv',
        })),
      });
      if (!manual) await runner.query(
        'INSERT INTO daily_report_deliveries (scope_key, period_end) VALUES (?,?)', [scope, period],
      );
      return { sent: true, recipientCount: recipients.length };
    } finally {
      try { await runner.query('SELECT RELEASE_LOCK(?)', [lock]); }
      finally { await runner.release(); }
    }
  }
}
