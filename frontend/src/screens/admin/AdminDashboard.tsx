import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, LineChart, Line, ResponsiveContainer } from 'recharts';
import { api } from '../../lib/api';

/**
 * Admin dashboard (read-replica-backed). Filters: branch, date range.
 * Tabs: footfall, peak hours, host-wise, overstays. Exports go through
 * the async export job (S3 + notification center) — the UI never
 * synchronously streams large CSVs.
 */
export function AdminDashboard() {
  const [range, setRange] = useState({ from: daysAgo(30), to: today() });

  const footfall = useQuery({
    queryKey: ['footfall', range],
    queryFn: () => api.get('/reports/footfall', {
      params: { ...range, groupBy: 'day' },
    }).then((r) => r.data),
  });

  const peaks = useQuery({
    queryKey: ['peaks', range],
    queryFn: () => api.get('/reports/footfall', { params: { ...range, groupBy: 'hour' } }).then((r) => r.data),
  });

  const overstays = useQuery({
    queryKey: ['overstays', range],
    queryFn: () => api.get('/reports/footfall', { params: { ...range, type: 'overstay' } }).then((r) => r.data),
  });

  return (
    <div className="p-8 bg-gray-50 min-h-screen">
      <header className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-hal-blue">VMS Dashboard — All branches</h1>
        <div className="flex gap-3">
          <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className="border p-2 rounded" />
          <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className="border p-2 rounded" />
          <ExportButtons />
        </div>
      </header>

      <div className="grid grid-cols-4 gap-4 mb-6">
        <Kpi label="Visitors (30d)" value={footfall.data?.total} />
        <Kpi label="Currently inside" value={footfall.data?.inside} />
        <Kpi label="Approvals pending" value={footfall.data?.pendingApprovals} />
        <Kpi label="Overstays (30d)" value={overstays.data?.total} tone="warn" />
      </div>

      <section className="bg-white rounded shadow p-4 mb-6">
        <h2 className="font-semibold mb-2">Daily footfall</h2>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={footfall.data?.byDay ?? []}>
            <XAxis dataKey="day" /><YAxis /><Tooltip />
            <Legend /><Bar dataKey="checkins" name="Check-ins" fill="#0b3d91" />
          </BarChart>
        </ResponsiveContainer>
      </section>

      <section className="bg-white rounded shadow p-4">
        <h2 className="font-semibold mb-2">Peak hours</h2>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={peaks.data?.byHour ?? []}>
            <XAxis dataKey="hour" /><YAxis /><Tooltip />
            <Line dataKey="checkins" name="Check-ins" stroke="#e8a317" strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </section>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value?: number; tone?: 'warn' }) {
  return (
    <div className="bg-white rounded shadow p-4">
      <p className="text-sm text-gray-500">{label}</p>
      <p className={`text-3xl font-bold ${tone === 'warn' ? 'text-amber-600' : 'text-hal-blue'}`}>{value ?? '—'}</p>
    </div>
  );
}

function ExportButtons() {
  const queue = (format: 'csv' | 'pdf') =>
    api.post('/reports/export', { reportType: 'footfall', format, from: daysAgo(30), to: today() });
  return (
    <div className="flex gap-2">
      <button onClick={() => queue('csv')} className="border border-hal-blue text-hal-blue px-4 rounded">CSV</button>
      <button onClick={() => queue('pdf')} className="border border-hal-blue text-hal-blue px-4 rounded">PDF</button>
    </div>
  );
}

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
