import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BarChartOutlined, DownloadOutlined, MailOutlined } from '@ant-design/icons';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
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
const dateFor = (offset: number) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(Date.now() + offset * 86400000));

export function AdminDashboard() {
  const { data } = useWorkspace();
  const branches = eligibleBranches(data?.branches, 'report.read');
  const [selected, setSelected] = useState('');
  const [range, setRange] = useState({ from: dateFor(-7), to: dateFor(0) });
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
    meta: { errorToast: 'Weekly report could not be sent.' },
    onSuccess: result => toast(result.sent ? 'Weekly report sent.' : result.reason ?? 'Report not sent.', result.sent ? 'success' : 'status'),
    mutationFn: () => api.post<{ sent: boolean; recipientCount?: number; reason?: string }>(`${base}/weekly/send`).then(response => response.data),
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
          <MailOutlined aria-hidden="true" /> {weekly.isPending ? 'Sending…' : 'Send weekly report'}</button>}
      </div>} />
    {weekly.data && <Callout tone={weekly.data.sent ? 'success' : 'warning'}>{weekly.data.sent
      ? `Weekly report sent to ${weekly.data.recipientCount} recipient(s).` : weekly.data.reason}</Callout>}
    {(weekly.isError || file.isError) && <Callout tone="error">{weekly.isError ? 'Weekly report could not be sent.' : 'Export could not be downloaded.'}</Callout>}
    <div className="report-filters">
      <BranchField id="report-branch" branches={branches} value={branch?.id ?? ''} onChange={id => { setSelected(id); weekly.reset(); }} />
      <Field id="report-from" label="From"><CalendarField id="report-from" value={range.from} onChange={from => setRange({ ...range, from })} /></Field>
      <Field id="report-to" label="To"><CalendarField id="report-to" value={range.to} onChange={to => setRange({ ...range, to })} /></Field>
      <Field id="report-division" label="Division"><input id="report-division" placeholder="All divisions" value={division} onChange={event => setDivision(event.target.value)} /></Field>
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
        <Chart title="Daily footfall" rows={totals.byDay.map(row => ({ label: row.day, checkins: row.checkins }))} />
        <Chart title="Peak hours" rows={totals.byHour.filter(row => row.checkins > 0).map(row => ({ label: row.hour, checkins: row.checkins }))} />
      </div>
      <div className="report-division-panel"><Panel title="Visits by division" icon={<BarChartOutlined />}>
        {totals.byDivision.length ? <div className="comparison-grid" role="table" aria-label="Visits by division">
          <div role="row" className="comparison-row comparison-head">
            <span role="columnheader">Division</span><span role="columnheader">Visits</span>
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
  return <Panel title={title} icon={<BarChartOutlined />}>
    {rows.length ? <div className="chart-box" role="img" aria-label={`${title}: ${rows.map(row => `${row.label} ${row.checkins}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={rows}>
          <CartesianGrid vertical={false} stroke="#e3e9ed" />
          <XAxis dataKey="label" tickLine={false} tick={{ fill: '#536579', fontSize: 11 }} />
          <YAxis width={32} allowDecimals={false} tick={{ fill: '#536579', fontSize: 11 }} />
          <Tooltip /><Bar dataKey="checkins" name="Check-ins" fill="#176b63" radius={[5, 5, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div> : <StatusMessage>No check-ins for this period.</StatusMessage>}
  </Panel>;
}
