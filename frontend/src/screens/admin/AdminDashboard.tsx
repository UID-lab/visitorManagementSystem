import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  BarChartOutlined, CheckCircleOutlined, ClockCircleOutlined, DownloadOutlined, TeamOutlined, UserOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, LineChart, Line, ResponsiveContainer, CartesianGrid } from 'recharts';
import { api } from '../../lib/api';
import { Callout, Field, PageHeader, Panel, StatusMessage } from '../../ui/components';

interface Footfall {
  total?: number;
  inside?: number;
  pendingApprovals?: number;
  byDay?: Array<{ day: string; checkins: number }>;
}

export function AdminDashboard() {
  const [range, setRange] = useState({ from: daysAgo(30), to: today() });

  const footfall = useQuery({
    queryKey: ['footfall', range],
    queryFn: () => api.get<Footfall>('/reports/footfall', { params: { ...range, groupBy: 'day' } }).then((r) => r.data),
  });

  const peaks = useQuery({
    queryKey: ['peaks', range],
    queryFn: () => api.get<{ byHour?: Array<{ hour: string; checkins: number }> }>('/reports/footfall', {
      params: { ...range, groupBy: 'hour' },
    }).then((r) => r.data),
  });

  const overstays = useQuery({
    queryKey: ['overstays', range],
    queryFn: () => api.get<{ total?: number }>('/reports/footfall', {
      params: { ...range, type: 'overstay' },
    }).then((r) => r.data),
  });

  return (
    <>
      <PageHeader title="Admin dashboard" description="Visitor activity across all branches." actions={<ExportButtons />} />
      <div className="report-filters">
        <Field id="report-from" label="From">
          <input id="report-from" type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        </Field>
        <Field id="report-to" label="To">
          <input id="report-to" type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </Field>
      </div>
      {(footfall.isError || peaks.isError || overstays.isError) && <Callout tone="warning">Some report data is unavailable.</Callout>}
      <div className="kpi-grid">
        <Kpi label="Visitors" value={footfall.data?.total} icon={<UserOutlined />} loading={footfall.isLoading} />
        <Kpi label="Currently inside" value={footfall.data?.inside} icon={<TeamOutlined />} loading={footfall.isLoading} />
        <Kpi label="Approvals pending" value={footfall.data?.pendingApprovals} icon={<CheckCircleOutlined />} loading={footfall.isLoading} />
        <Kpi label="Overstays" value={overstays.data?.total} icon={<ClockCircleOutlined />} loading={overstays.isLoading} />
      </div>
      <div className="chart-grid">
        <Panel title="Daily footfall" subtitle="Check-ins by date" icon={<BarChartOutlined />}>
          <ChartState loading={footfall.isLoading} error={footfall.isError} empty={!footfall.data?.byDay?.length}>
            <div className="chart-box" role="img" aria-label={`Daily check-ins: ${footfall.data?.byDay?.map(({ day, checkins }) => `${day} ${checkins}`).join(', ')}`}>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={footfall.data?.byDay ?? []}>
                  <CartesianGrid vertical={false} stroke="#e3e9ed" />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: '#536579', fontSize: 11 }} />
                  <YAxis width={32} tickLine={false} axisLine={false} tick={{ fill: '#536579', fontSize: 11 }} />
                  <Tooltip /><Bar dataKey="checkins" name="Check-ins" fill="#00756f" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartState>
        </Panel>
        <Panel title="Peak hours" subtitle="Check-ins by hour" icon={<ClockCircleOutlined />}>
          <ChartState loading={peaks.isLoading} error={peaks.isError} empty={!peaks.data?.byHour?.length}>
            <div className="chart-box" role="img" aria-label={`Check-ins by hour: ${peaks.data?.byHour?.map(({ hour, checkins }) => `${hour} ${checkins}`).join(', ')}`}>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={peaks.data?.byHour ?? []}>
                  <CartesianGrid vertical={false} stroke="#e3e9ed" />
                  <XAxis dataKey="hour" tickLine={false} axisLine={false} tick={{ fill: '#536579', fontSize: 11 }} />
                  <YAxis width={32} tickLine={false} axisLine={false} tick={{ fill: '#536579', fontSize: 11 }} />
                  <Tooltip /><Line dataKey="checkins" name="Check-ins" stroke="#0b527a" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </ChartState>
        </Panel>
      </div>
    </>
  );
}

function ChartState({ loading, error, empty, children }: { loading: boolean; error: boolean; empty: boolean; children: ReactNode }) {
  if (loading) return <StatusMessage kind="loading">Loading report…</StatusMessage>;
  if (error) return <StatusMessage kind="error">This report could not be loaded.</StatusMessage>;
  if (empty) return <StatusMessage>No check-ins for this period.</StatusMessage>;
  return <>{children}</>;
}

function Kpi({ label, value, icon, loading }: { label: string; value?: number; icon: ReactNode; loading: boolean }) {
  return (
    <div className="kpi" aria-busy={loading}>
      <span className="icon-tile" aria-hidden="true">{icon}</span>
      <dl><dt>{label}</dt><dd>{loading ? '…' : value ?? '—'}</dd></dl>
    </div>
  );
}

function ExportButtons() {
  const queue = useMutation({
    mutationFn: (format: 'csv' | 'pdf') => api.post('/reports/export', { reportType: 'footfall', format, from: daysAgo(30), to: today() }),
  });
  return (
    <div className="export-actions">
      <div className="button-group">
        <button disabled={queue.isPending} onClick={() => queue.mutate('csv')} className="button button--secondary"><DownloadOutlined aria-hidden="true" /> CSV</button>
        <button disabled={queue.isPending} onClick={() => queue.mutate('pdf')} className="button button--secondary"><DownloadOutlined aria-hidden="true" /> PDF</button>
      </div>
      {queue.isError && <p className="field-error" role="alert">Export request failed.</p>}
      {queue.isSuccess && <p className="muted" role="status">Export requested.</p>}
    </div>
  );
}

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
