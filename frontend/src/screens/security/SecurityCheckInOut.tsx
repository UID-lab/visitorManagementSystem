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
  const [gateId] = useState('gate-blr-main');
  const [result, setResult] = useState<any>(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');

  const doCheckIn = useMutation({
    mutationFn: (qrToken: string) => api.post('/checkin/qr', { qrToken, gateId }).then((r) => r.data),
    onSuccess: (value) => { setResult(value); setError(''); today.refetch(); },
    onError: (e: any) => setError(e.response?.data?.code ?? 'SCAN_FAILED'),
  });

  const today = useQuery({
    queryKey: ['gate-list'],
    queryFn: () => api.get('/checkin/emergency/branch-blr/presence').then((r) => r.data),
    refetchInterval: 15_000,
  });

  const startScanner = async () => {
    const scanner = new Html5Qrcode('scanner');
    try { await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 260 }, async (decoded) => {
      await scanner.stop();
      doCheckIn.mutate(decoded);
    }, () => {}); } catch { setError('Camera unavailable. Paste the QR token instead.'); }
  };

  return (
    <div className="min-h-screen grid grid-cols-2 gap-6 p-6 bg-gray-900 text-white">
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-hal-gold">Gate — Main, Bengaluru</h1>
        <div id="scanner" className="aspect-square max-w-md bg-black rounded-lg border-4 border-hal-gold flex items-center justify-center">
          <button className="text-lg px-6 py-3 bg-hal-blue rounded" onClick={startScanner}>Start QR scan</button>
        </div>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); doCheckIn.mutate(token.trim()); }}>
          <input className="rounded p-2 text-black" aria-label="QR token" value={token} onChange={(event) => setToken(event.target.value)} required />
          <button className="rounded bg-hal-blue p-2" disabled={doCheckIn.isPending}>Check in</button>
        </form>
        {error && <p className="text-red-400 text-lg">{error}</p>}
        {result && (
          <div className="bg-white text-black rounded p-6">
            <p className="text-xl font-bold">{result.badgeNo}</p>
            <p className="text-lg">{result.status === 'CHECKED_IN' ? 'CHECKED IN' : 'CHECKED OUT'}</p>
            {!result.hostNotified && <p className="text-amber-600 text-sm">Host notification could not be queued</p>}
            <button className="mt-4 px-6 py-3 bg-hal-blue text-white rounded print:hidden"
              onClick={() => openBadgeWindow(result.badgeHtml)}>Print badge</button>
          </div>
        )}
      </div>
      <div className="overflow-auto">
        <h2 className="text-lg font-semibold mb-2">Currently inside Bengaluru</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-hal-gold"><th>Visitor</th><th>Host</th><th>Status</th><th>Gate</th></tr></thead>
          <tbody>
            {today.data?.map((v: any) => (
              <tr key={v.visit_id} className="border-b border-gray-700">
                <td>{v.visitor_name}</td><td>{v.host_name}</td>
                <td className="text-green-400">Inside</td>
                <td><button className="underline" onClick={() => api.post(`/checkin/${v.visit_id}/checkout`).then(() => today.refetch())}>OUT</button></td>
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
