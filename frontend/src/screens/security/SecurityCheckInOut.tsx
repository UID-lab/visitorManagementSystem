import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircleOutlined, PrinterOutlined, QrcodeOutlined, TeamOutlined } from '@ant-design/icons';
import axios from 'axios';
import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeScannerState } from 'html5-qrcode';
import { api } from '../../lib/api';
import { Callout, Field, PageHeader, Panel } from '../../ui/components';
import { PresenceTable, type PresentVisitor } from '../../ui/PresenceTable';

interface CheckInResult {
  badgeNo: string;
  status: string;
  hostNotified: boolean;
  badgeHtml: string;
}

export function SecurityCheckInOut() {
  const gateId = 'gate-blr-main';
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [camera, setCamera] = useState<'idle' | 'starting' | 'active'>('idle');
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const today = useQuery({
    queryKey: ['gate-list'],
    queryFn: () => api.get<PresentVisitor[]>('/checkin/emergency/branch-blr/presence').then((r) => r.data),
    refetchInterval: 15_000,
  });

  const doCheckIn = useMutation({
    mutationFn: (qrToken: string) => api.post<CheckInResult>('/checkin/qr', { qrToken, gateId }).then((r) => r.data),
    onSuccess: (value) => { setResult(value); setError(''); today.refetch(); },
    onError: (err) => setError(axios.isAxiosError(err) ? err.response?.data?.code ?? 'SCAN_FAILED' : 'SCAN_FAILED'),
  });

  const checkout = useMutation({
    mutationFn: (visitId: string) => api.post(`/checkin/${visitId}/checkout`),
    onSuccess: () => today.refetch(),
  });

  useEffect(() => () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (scanner?.getState() === Html5QrcodeScannerState.SCANNING) {
      void scanner.stop().catch(() => undefined);
    }
  }, []);

  const startScanner = async () => {
    const scanner = new Html5Qrcode('scanner');
    scannerRef.current = scanner;
    setCamera('starting');
    try {
      await scanner.start({
        facingMode: 'environment',
      }, {
        fps: 10,
        qrbox: (width, height) => {
          const size = Math.floor(Math.min(width, height) * 0.68);
          return { width: size, height: size };
        },
      }, async (decoded) => {
        if (scannerRef.current !== scanner) return;
        scannerRef.current = null;
        await scanner.stop();
        setCamera('idle');
        doCheckIn.mutate(decoded);
      }, () => {});
      if (scannerRef.current === scanner) setCamera('active');
      else await scanner.stop();
    } catch {
      if (scannerRef.current !== scanner) return;
      scannerRef.current = null;
      setCamera('idle');
      setError('Camera unavailable. Paste the QR token instead.');
    }
  };

  return (
    <>
      <PageHeader title="Gate operations" description="Main gate, Bengaluru" />
      <div className="gate-layout">
        <Panel title="Visitor check-in" subtitle="Scan a visitor’s pass or enter its QR token." icon={<QrcodeOutlined />}>
          <div className="scanner-frame" data-camera={camera}>
            <div id="scanner" />
            {camera !== 'active' && (
              <div className="scanner-placeholder">
                <span className="scan-target" aria-hidden="true"><QrcodeOutlined /></span>
                <button className="button button--secondary" onClick={startScanner} disabled={camera === 'starting'}>
                  {camera === 'starting' ? 'Opening camera…' : 'Start QR scan'}
                </button>
              </div>
            )}
          </div>
          <form className="token-form" aria-busy={doCheckIn.isPending} onSubmit={(event) => { event.preventDefault(); doCheckIn.mutate(token.trim()); }}>
            <Field id="gate-token" label="QR token">
              <input id="gate-token" placeholder="Paste token" value={token} onChange={(event) => setToken(event.target.value)} required />
            </Field>
            <button className="button button--primary" disabled={doCheckIn.isPending}>
              {doCheckIn.isPending ? 'Checking in…' : 'Check in'}
            </button>
          </form>
          {error && <Callout tone="error">{error}</Callout>}
          {result && (
            <div className="badge-summary" aria-live="polite">
              <p><CheckCircleOutlined aria-hidden="true" /> {result.status === 'CHECKED_IN' ? 'Checked in' : 'Checked out'}</p>
              <strong>{result.badgeNo}</strong>
              {!result.hostNotified && <p>Host notification could not be queued.</p>}
              <button className="button button--secondary print:hidden" onClick={() => openBadgeWindow(result.badgeHtml)}>
                <PrinterOutlined aria-hidden="true" /> Print badge
              </button>
            </div>
          )}
        </Panel>
        <Panel title="Currently inside Bengaluru" icon={<TeamOutlined />}
          actions={today.data && <span className="status-pill"><i /> {today.data.length} inside</span>}>
          {checkout.isError && <Callout tone="error">Checkout failed. Please try again.</Callout>}
          <PresenceTable visitors={today.data ?? []} loading={today.isLoading} error={today.isError} action={(visitor) => (
            <button className="button button--secondary button--small" aria-label={`Check out ${visitor.visitor_name}`} disabled={checkout.isPending}
              onClick={() => checkout.mutate(visitor.visit_id)}>
              {checkout.isPending && checkout.variables === visitor.visit_id ? 'Checking out…' : 'Check out'}
            </button>
          )} />
        </Panel>
      </div>
    </>
  );
}

function openBadgeWindow(html: string) {
  const w = window.open('', '_blank');
  w?.document.write(html);
  w?.print();
}
