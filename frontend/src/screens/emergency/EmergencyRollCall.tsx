import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

interface PresentVisitor {
  visit_id: string;
  visitor_name: string;
  host_name: string;
  badge_no: string;
  since: string;
}

export function EmergencyRollCall() {
  const branchId = 'branch-blr';
  const presence = useQuery({
    queryKey: ['rollcall', branchId],
    queryFn: () => api.get<PresentVisitor[]>(`/checkin/emergency/${branchId}/presence`).then(({ data }) => data),
    refetchInterval: 10_000,
  });
  const rows = presence.data ?? [];

  return (
    <main className="min-h-screen space-y-4 bg-gray-900 p-6 text-white">
      <h1 className="text-3xl font-bold">Current presence — Bengaluru</h1>
      <p>Inside: {rows.length}. Evacuation marking is unavailable.</p>
      {presence.isError && <p role="alert">Could not load branch presence.</p>}
      <table className="w-full text-left">
        <thead><tr className="border-b"><th>Visitor</th><th>Host</th><th>Badge</th><th>Inside since</th></tr></thead>
        <tbody>
          {rows.map((visitor) => (
            <tr key={visitor.visit_id} className="border-b">
              <td className="py-3">{visitor.visitor_name}</td>
              <td>{visitor.host_name}</td>
              <td>{visitor.badge_no}</td>
              <td>{new Date(visitor.since).toLocaleTimeString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
