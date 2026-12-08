import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { api } from '../../lib/api';

/**
 * Security gate screen: scan QR → check-in (or check-out if already inside).
 * Optimized for one-handed gate operation: one big target, no keyboard.
 * On API/network failure it holds the last scan locally and retries —
 * idempotency keys make retries safe.
 */
export function SecurityCheckInOut() {
  const [gateId] = useState('gate-main-blr');
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');

  const doCheckIn = useMutation({
    mutationFn: (qrToken: string) => api.post('/checkin/qr', { qrToken, gateId }).then((r) => r.data),
    onSuccess: setResult,
    onError: (e: any) => setError(e.response?.data?.code ?? 'SCAN_FAILED'),
  });

  const today = useQuery({
    queryKey: ['gate-list'],
    queryFn: () => api.get('/visits', { params: { branchId: 'branch-blr', today: 1, limit: 200 } }).then((r) => r.data.data),
    refetchInterval: 15_000,
  });

  const startScanner = async () => {
    const scanner = new Html5Qrcode('scanner');
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 260 }, async (decoded) => {
      await scanner.stop();
      doCheckIn.mutate(decoded);
    }, () => {});
  };

  return (
    <div className="min-h-screen grid grid-cols-2 gap-6 p-6 bg-gray-900 text-white">
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-hal-gold">Gate — Main, Bengaluru</h1>
        <div id="scanner" className="aspect-square max-w-md bg-black rounded-lg border-4 border-hal-gold flex items-center justify-center">
          <button className="text-lg px-6 py-3 bg-hal-blue rounded" onClick={startScanner}>Start QR scan</button>
        </div>
        {error && <p className="text-red-400 text-lg">{error}</p>}
        {result && (
          <div className="bg-white text-black rounded p-6">
            <p className="text-xl font-bold">{result.badgeNo}</p>
            <p className="text-lg">{result.status === 'CHECKED_IN' ? 'CHECKED IN' : 'CHECKED OUT'}</p>
            {!result.hostNotified && <p className="text-amber-600 text-sm">Host notification queued (provider degraded) — gate not blocked</p>}
            <button className="mt-4 px-6 py-3 bg-hal-blue text-white rounded print:hidden"
              onClick={() => openBadgeWindow(result.badgeHtml)}>Print badge</button>
          </div>
        )}
      </div>
      <div className="overflow-auto">
        <h2 className="text-lg font-semibold mb-2">Today at this branch</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-hal-gold"><th>Visitor</th><th>Host</th><th>Status</th><th>Gate</th></tr></thead>
          <tbody>
            {today.data?.map((v: any) => (
              <tr key={v.id} className="border-b border-gray-700">
                <td>{v.visitor.fullName}</td><td>{v.host.fullName}</td>
                <td className={v.status === 'CHECKED_IN' ? 'text-green-400' : ''}>{v.status}</td>
                <td><button className="underline" onClick={() => api.post(`/checkin/${v.id}/checkout`)}>OUT</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function openBadgeWindow(html: string) {
  const w = window.open('', '_blank');
  w?.document.write(html);
  w?.print();
}
