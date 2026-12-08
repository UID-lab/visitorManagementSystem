import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

/**
 * Emergency roll-call (D9). Data source: /emergency/:branchId/presence —
 * a single indexed read. Live updates via a branch-scoped WebSocket; a
 * 10s poll is the fallback when the socket is down. Marking people
 * accounted-for is idempotent, so taps on flaky Wi-Fi are safe.
 */
export function EmergencyRollCall() {
  const branchId = 'branch-blr';
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const presence = useQuery({
    queryKey: ['rollcall', branchId],
    queryFn: () => api.get(`/emergency/${branchId}/presence`).then((r) => r.data),
    refetchInterval: 10_000, // WS fallback
  });

  useEffect(() => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://api/v1/ws/branch/${branchId}`);
    ws.onmessage = (m) => {
      if (JSON.parse(m.data).type === 'presence.updated') presence.refetch();
    };
    return () => ws.close();
  }, [branchId]);

  const mark = useMutation({
    mutationFn: (visitIds: string[]) => api.post(`/emergency/${branchId}/rollcall`, { visitIds, assemblyPoint: 'Front lawn' }),
  });

  const rows = (presence.data?.entries ?? []) as any[];
  const accounted = rows.filter((r) => r.accounted).length;

  return (
    <div className={`min-h-screen p-6 ${presence.data?.emergencyMode ? 'bg-red-900' : 'bg-gray-900'} text-white`}>
      <header className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold">EMERGENCY ROLL-CALL — Bengaluru</h1>
        <div className="text-xl">
          Inside: <b>{presence.data?.totalInside ?? rows.length}</b> · Accounted: <b className="text-green-400">{accounted}</b>
        </div>
      </header>

      <button
        className="mb-4 px-6 py-3 rounded font-bold bg-green-700 disabled:opacity-50"
        disabled={selected.size === 0 || mark.isPending}
        onClick={() => { mark.mutate([...selected]); setSelected(new Set()); }}>
        Mark {selected.size} accounted (at Front lawn)
      </button>

      <table className="w-full text-lg">
        <thead><tr className="border-b">
          <th>Name</th><th>Company</th><th>Host</th><th>Inside since</th><th>Accounted</th><th>Pick</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.visit_id} className={`border-b ${r.accounted ? 'bg-green-900/40' : ''}`}>
              <td className="py-3 font-semibold">{r.visitor_name}</td>
              <td>{r.company}</td>
              <td>{r.host_name}</td>
              <td>{new Date(r.since).toLocaleTimeString()}</td>
              <td>{r.accounted ? '✔' : '—'}</td>
              <td><input type="checkbox" checked={selected.has(r.visit_id)}
                onChange={() => toggle(selected, setSelected, r.visit_id)} className="w-6 h-6" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function toggle(set: Set<string>, setSelected: (s: Set<string>) => void, id: string) {
  const next = new Set(set);
  next.has(id) ? next.delete(id) : next.add(id);
  setSelected(next);
}
