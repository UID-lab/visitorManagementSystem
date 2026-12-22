import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BarChartOutlined, DownloadOutlined, MailOutlined } from '@ant-design/icons';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { todayInIndia as dateFor } from '../../lib/exports';
import { formatDashboardDate } from '../../lib/dashboardDate';
import { toast } from '../../ui/Toast';
import { api } from '../../lib/api';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { BranchField, CalendarField } from '../../ui/Controls';
import { Callout, Field, PageHeader, Panel, StatusMessage } from '../../ui/components';

type Counts = { total: number; checkIns: number; checkOuts: number; inside: number; pending: number; overstays: number };
interface Activity extends Counts {
  byDay: { day: string; checkins: number }[];
  byHour: { hour: string; checkins: number }[];
  byDivision: ({ division: string | null } & Counts)[];
}
export function AdminDashboard() {
  const { data } = useWorkspace();
  const branches = eligibleBranches(data?.branches, 'report.read');
  const [selected, setSelected] = useState('');
  const [range, setRange] = useState({ from: dateFor(-7), to: dateFor() });
  const [division, setDivision] = useState('');
  const branch = branches.find(item => item.id === selected) ?? branches[0];
  const base = `/reports/branches/${branch?.id}`;
  const params = { ...range, division: division.trim() || undefined };
  const valid = Boolean(branch && range.from && range.to && range.from <= range.to);
  const activity = useQuery({
    queryKey: ['branch-activity', branch?.id, params],
    enabled: valid,
    queryFn: () => api.get<Activity>(`${base}/activity`, { params }).then(response => response.data),
  });
  const weekly = useMutation({
    meta: { errorToast: 'Daily report could not be sent.' },
    onSuccess: result => toast(result.sent ? 'Daily report sent.' : result.reason ?? 'Report not sent.', result.sent ? 'success' : 'status'),
    mutationFn: () => api.post<{ sent: boolean; recipientCount?: number; reason?: string }>(`${base}/daily/send`).then(response => response.data),
  });
  const file = useMutation({
    meta: { successToast: 'Report downloaded.', errorToast: 'Report download failed.' },
    mutationFn: async (format: 'csv' | 'pdf') => {
      const { data: blob } = await api.get<Blob>(`${base}/activity.${format}`, { params, responseType: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `visitor-statistics.${format}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  const totals = activity.data;
  return <>
    <PageHeader title="Admin dashboard" description={`Visitor activity · ${branch?.name ?? 'Choose a branch'}`}
      actions={<div className="button-group">
        {(['csv', 'pdf'] as const).map(format => <button type="button" key={format} className="button button--secondary" disabled={!valid || file.isPending} onClick={() => file.mutate(format)}>
          <DownloadOutlined aria-hidden="true" /> {format.toUpperCase()}</button>)}
        {branch?.permissions.includes('report.send') && <button type="button" className="button button--primary" disabled={weekly.isPending} onClick={() => weekly.mutate()}>
          <MailOutlined aria-hidden="true" /> {weekly.isPending ? 'Sending…' : 'Send daily report'}</button>}
      </div>} />
    {weekly.data && <Callout tone={weekly.data.sent ? 'success' : 'warning'}>{weekly.data.sent
      ? `Daily report sent to ${weekly.data.recipientCount} recipient(s).` : weekly.data.reason}</Callout>}
    {(weekly.isError || file.isError) && <Callout tone="error">{weekly.isError ? 'Daily report could not be sent.' : 'Export could not be downloaded.'}</Callout>}
    <div className="report-filters">
      <BranchField id="report-branch" branches={branches} value={branch?.id ?? ''} onChange={id => { setSelected(id); weekly.reset(); }} />
      <Field id="report-from" label="From"><CalendarField id="report-from" value={range.from} onChange={from => setRange({ ...range, from })} /></Field>
      <Field id="report-to" label="To"><CalendarField id="report-to" value={range.to} onChange={to => setRange({ ...range, to })} /></Field>
      <Field id="report-division" label="Division/Department"><input id="report-division" placeholder="All divisions/departments" value={division} onChange={event => setDivision(event.target.value)} /></Field>
    </div>
    {!valid && <StatusMessage kind="error">Choose a valid start and end date.</StatusMessage>}
    {valid && activity.isLoading && <StatusMessage kind="loading">Loading branch activity…</StatusMessage>}
    {activity.isError && <StatusMessage kind="error">Could not load branch activity. Check that the dates span at most 93 days.</StatusMessage>}
    {totals && <>
      <div className="kpi-grid">
        {[['Visits', totals.total], ['Currently inside', totals.inside], ['Approvals pending', totals.pending], ['Overstays', totals.overstays]].map(([label, value]) =>
          <div className="kpi" key={label}><dl><dt>{label}</dt><dd>{value}</dd></dl></div>)}
      </div>
      <div className="chart-grid">
        <Chart title="Daily footfall" rows={totals.byDay.map(row => ({ label: formatDashboardDate(row.day), checkins: row.checkins }))} />
        <Chart title="Peak hours" rows={totals.byHour.map(row => ({ label: row.hour, checkins: row.checkins }))} />
      </div>
      <div className="report-division-panel"><Panel title="Visits by Division/Department" icon={<BarChartOutlined />}>
        {totals.byDivision.length ? <div className="comparison-grid" role="table" aria-label="Visits by Division/Department">
          <div role="row" className="comparison-row comparison-head">
            <span role="columnheader">Division/Department</span><span role="columnheader">Visits</span>
            <span role="columnheader">Check-ins</span><span role="columnheader">Checkouts</span>
          </div>
          {totals.byDivision.map(row => <div className="comparison-row" role="row" key={row.division ?? 'legacy'}>
            <span role="rowheader">{row.division ?? 'Unspecified'}</span><span role="cell">{row.total}</span>
            <span role="cell">{row.checkIns}</span><span role="cell">{row.checkOuts}</span>
          </div>)}
        </div> : <StatusMessage>No visits match these filters.</StatusMessage>}
      </Panel></div>
    </>}
  </>;
}

function Chart({ title, rows }: { title: string; rows: { label: string; checkins: number }[] }) {
  const daily = title === 'Daily footfall';
  const peak = rows.reduce<(typeof rows)[number] | undefined>((highest, row) =>
    !highest || row.checkins > highest.checkins ? row : highest, undefined);
  const ticks = { fill: 'var(--muted)', fontSize: 11 };
  const axes = [
    <CartesianGrid key="grid" vertical={false} stroke="var(--line)" strokeDasharray="3 5" />,
    <XAxis key="x" dataKey="label" minTickGap={20} axisLine={false} tickLine={false} tick={ticks}
      tickFormatter={value => daily ? value : value.slice(0, 2)} />,
    <YAxis key="y" width={32} allowDecimals={false} axisLine={false} tickLine={false} tick={ticks} />,
    <Tooltip key="tooltip" contentStyle={{ color: 'var(--ink)', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12 }}
      itemStyle={{ color: 'var(--ink)' }} cursor={{ fill: 'var(--teal-pale)' }} />,
  ];
  return <Panel title={title} subtitle={daily ? 'Arrival volume by calendar date' : 'Arrival distribution by time of day'} icon={<BarChartOutlined />}>
    {peak && peak.checkins > 0 ? <>
      <div className="chart-insight"><span>Peak {daily ? 'date' : 'hour'}</span><strong>{peak.label}</strong><span>{peak.checkins} check-ins</span></div>
      <div className="chart-box" role="img" aria-label={`${title}: ${rows.map(row => `${row.label} ${row.checkins}`).join(', ')}`}>
        <ResponsiveContainer width="100%" height={245}>
          {daily ? <AreaChart data={rows}>
            <defs><linearGradient id="footfall-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-accent)" stopOpacity={0.32} /><stop offset="100%" stopColor="var(--chart-accent)" stopOpacity={0.03} />
            </linearGradient></defs>
            {axes}
            <Area type="monotone" dataKey="checkins" name="Check-ins" stroke="var(--chart-accent)" strokeWidth={3} fill="url(#footfall-fill)"
              dot={{ r: 3, fill: 'var(--chart-accent)' }} isAnimationActive={false} />
          </AreaChart> : <BarChart data={rows}>
            {axes}
            <Bar dataKey="checkins" name="Check-ins" radius={[5, 5, 0, 0]} isAnimationActive={false}>
              {rows.map(row => <Cell key={row.label} fill={row.checkins === peak.checkins ? 'var(--chart-accent)' : 'var(--chart-secondary)'} />)}
            </Bar>
          </BarChart>}
        </ResponsiveContainer>
      </div>
    </> : <StatusMessage>No check-ins for this period.</StatusMessage>}
  </Panel>;
}
