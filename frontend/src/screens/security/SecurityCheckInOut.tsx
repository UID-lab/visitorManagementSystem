import { QRCodeSVG } from 'qrcode.react';
import { ArrivalVerification } from './ArrivalVerification';
import type { IdentityEvidence } from '../../ui/IdentityCapture';
import type { Gadget } from '../../ui/EntryDetails';
import { refreshVisitLists } from '../../lib/visitQueries';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircleOutlined, PrinterOutlined, QrcodeOutlined, TeamOutlined } from '@ant-design/icons';
import axios from 'axios';
import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeScannerState } from 'html5-qrcode';
import { api } from '../../lib/api';
import { openBadgeWindow } from '../../lib/printBadge';
import { Callout, Field, PageHeader, Panel } from '../../ui/components';
import { PresenceTable, type PresentVisitor } from '../../ui/PresenceTable';

import { BranchField } from '../../ui/Controls';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { GuardReview, type Review } from './GuardReview';

interface GateApproval {
  visitId: string;
  visitor: string;
  host: string;
  starts: string;
  remindedAt: string | null;
}

interface CheckInResult {
  badgeNo: string;
  status: string;
  hostNotified: boolean;
  badgeHtml: string;
  qrToken?: string;
  passEmailScheduled?: boolean;
}

export function SecurityCheckInOut() {
  const client = useQueryClient();
  const access = useWorkspace();
  const branches = eligibleBranches(access.data?.branches, 'checkin.execute');
  const [selectedBranch, setSelectedBranch] = useState('');
  const branch = branches.find(item => item.id === selectedBranch) ?? branches[0];
  const [division, setDivision] = useState('');
  const [reviewed, setReviewed] = useState<{ token: string; review: Review } | null>(null);
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [error, setError] = useState('');
  const [camera, setCamera] = useState<'idle' | 'starting' | 'active'>('idle');
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const today = useQuery({
    queryKey: ['gate-list', branch?.id, division],
    enabled: Boolean(branch),
    queryFn: () => api.get<PresentVisitor[]>(`/checkin/emergency/${branch?.id}/presence`, { params: { division: division.trim() || undefined } }).then((r) => r.data),
    refetchInterval: 15_000,
  });

  const approvalQueue = useQuery({
    queryKey: ['gate-approval-queue', branch?.id],
    enabled: Boolean(branch),
    queryFn: () => api.get<GateApproval[]>('/approvals/gate-queue', { params: { branchId: branch?.id } }).then(r => r.data),
    refetchInterval: 2500,
  });

  const preview = useMutation({
    meta: { successToast: 'Pass decoded. Review before entry.', errorToast: 'Pass could not be validated.' },
    mutationFn: (qrToken: string) => api.post<Review>('/checkin/qr/review', { qrToken }).then(({ data }) => ({ token: qrToken, review: data })),
    onMutate: () => { setError(''); setResult(null); setReviewed(null); reminder.reset(); },
    onSuccess: (value) => {
      if (value.review.branchId !== branch?.id) {
        setError(`This pass belongs to ${value.review.branch}. Select its branch to review it.`);
        return;
      }
      setReviewed(value);
    },
    onError: (err) => setError(axios.isAxiosError(err) ? err.response?.data?.message ?? 'Could not validate this pass' : 'Could not validate this pass'),
  });

  const doCheckIn = useMutation({
    meta: { successToast: 'Visitor checked in.', errorToast: 'Check-in failed.' },
    mutationFn: ({ qrToken, identityEvidence, gadgets }: { qrToken: string; identityEvidence?: IdentityEvidence[]; gadgets?: Gadget[] }) =>
      api.post<CheckInResult>(identityEvidence ? '/checkin/qr/arrival' : '/checkin/qr', {
        qrToken, gateId: branch?.gateId, identityEvidence,
        gadgets: gadgets?.map(({ clientId, ...gadget }) => gadget) ?? [],
      }).then(r => r.data),
    onSuccess: (value) => { setResult(value); setReviewed(null); setError(''); void refreshVisitLists(client); },
    onError: (err) => setError(axios.isAxiosError(err) ? err.response?.data?.message ?? 'Check-in failed.' : 'SCAN_FAILED'),
  });

  const printPass = useMutation({
    meta: { errorToast: 'Could not print this pass.' },
    mutationFn: ({ personIndex, facePhoto }: { personIndex: number; facePhoto?: string }) =>
      api.post<{ badgeHtml: string }>('/checkin/qr/pass', {
        qrToken: reviewed?.token, gateId: branch?.gateId, personIndex, facePhoto,
      }).then(r => r.data),
    onSuccess: (value) => { openBadgeWindow(value.badgeHtml); setError(''); },
    onError: (err) => setError(axios.isAxiosError(err) ? err.response?.data?.message ?? 'Could not print this pass.' : 'Could not print this pass.'),
  });

  const reminder = useMutation({
    mutationFn: (visitId: string) => api.post(`/approvals/visits/${visitId}/remind`),
    onSuccess: () => refreshVisitLists(client),
    meta: { successToast: 'Approval reminder queued.', errorToast: 'Could not queue the approval reminder.' },
  });

  const checkout = useMutation({
    meta: { successToast: 'Visitor checked out.', errorToast: 'Checkout failed.' },
    mutationFn: (visitId: string) => api.post(`/checkin/${visitId}/checkout`),
    onSuccess: () => refreshVisitLists(client),
  });

  useEffect(() => () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (scanner?.getState() === Html5QrcodeScannerState.SCANNING) {
      void scanner.stop().catch(() => undefined);
    }
  }, []);

  const startScanner = async () => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Camera requires HTTPS or localhost.');
      return;
    }
    if (scannerRef.current) return;
    const scanner = new Html5Qrcode('scanner');
    scannerRef.current = scanner;
    setCamera('starting');
    setError('');
    let decodedToken: string | undefined;
    let running = false;
    const reviewDecoded = async () => {
      if (scannerRef.current !== scanner || !decodedToken) return;
      scannerRef.current = null;
      try { await scanner.stop(); } catch { /* Review the pass even if cleanup fails. */ }
      setCamera('idle');
      preview.mutate(decodedToken);
    };
    const start = (camera: string | MediaTrackConstraints) => scanner.start(camera, {
      fps: 10, qrbox: (width, height) => {
        const size = Math.floor(Math.min(width, height) * 0.68);
        return { width: size, height: size };
      },
    }, (decoded) => {
      if (scannerRef.current !== scanner || decodedToken) return;
      // Some cameras can decode the initial frame before start() has resolved.
      decodedToken = decoded;
      if (running) void reviewDecoded();
    }, () => {});
    try {
      try {
        await start({ facingMode: 'environment' });
      } catch (error) {
        if (scannerRef.current !== scanner) return;
        if (/NotAllowed|Permission|SecurityError/i.test(String(error))) throw error;
        const [fallback] = await Html5Qrcode.getCameras();
        if (!fallback || scannerRef.current !== scanner) throw error;
        await start(fallback.id);
      }
      running = true;
      if (scannerRef.current === scanner) {
        if (decodedToken) await reviewDecoded();
        else setCamera('active');
      } else if (scanner.getState() === Html5QrcodeScannerState.SCANNING) await scanner.stop();
    } catch (error) {
      if (scannerRef.current !== scanner) return;
      scannerRef.current = null;
      setCamera('idle');
      setError(/NotAllowed|Permission|SecurityError/i.test(String(error))
        ? 'Camera access was denied. Allow camera access in your browser, then try again.'
        : 'Could not open a camera. Close other apps using it and try again.');
    }
  };

  const stopScanner = async () => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    scannerRef.current = null;
    await scanner.stop().catch(() => undefined);
    setCamera('idle');
  };

  if (reviewed?.review.source === 'PRE_REG') return <>
    <PageHeader title="Security Scan & Gate Check-In" description={`Verify arrivals at ${branch?.name ?? 'the gate'} and issue active passes.`} />
    {error && <Callout tone="error">{error}</Callout>}
    <ArrivalVerification key={reviewed.review.visitId} review={reviewed.review} pending={doCheckIn.isPending}
      printPending={printPass.isPending}
      onPrintPass={(personIndex, facePhoto) => printPass.mutate({ personIndex, facePhoto })}
      onConfirm={(identityEvidence, gadgets) => doCheckIn.mutate({ qrToken: reviewed.token, identityEvidence, gadgets })} />
    <button className="button button--secondary arrival-back" type="button" disabled={doCheckIn.isPending}
      onClick={() => { setReviewed(null); setError(''); }}>Back to Gate operations</button>
  </>;

  return (
    <>
      <PageHeader title="Gate operations" description={branch ? `${branch.name} gate` : 'No gate assigned'} />
      <div className="branch-control"><BranchField id="gate-branch" branches={branches} value={branch?.id ?? ''} onChange={id => {
        setSelectedBranch(id); setReviewed(null); setResult(null); setError(''); reminder.reset();
      }} /></div>
      <div className="gate-layout">
        <Panel title="Visitor check-in" subtitle="Start the camera and scan the visitor’s QR pass." icon={<QrcodeOutlined />}>
          <div className="scanner-frame" data-camera={camera}>
            <div id="scanner" />
            {camera !== 'active' && (
              <div className="scanner-placeholder">
                <span className="scan-target" aria-hidden="true"><QrcodeOutlined /></span>
                <button className="button button--secondary" onClick={startScanner} disabled={camera === 'starting' || preview.isPending || doCheckIn.isPending || !branch?.gateId}>
                  {camera === 'starting' ? 'Opening camera…' : 'Start QR scan'}
                </button>
              </div>
            )}
          </div>
          {camera === 'active' && <button type="button" className="button button--secondary camera-stop" onClick={() => void stopScanner()}>Stop camera</button>}
          {error && <Callout tone="error">{error}</Callout>}
          {result && (
            <div className="badge-summary" aria-live="polite">
              <p><CheckCircleOutlined aria-hidden="true" /> {result.status === 'CHECKED_IN' ? 'Checked in' : 'Checked out'}</p>
              <strong>{result.badgeNo}</strong>
              {result.qrToken && <div className="active-gate-qr">
                <QRCodeSVG value={result.qrToken} title="Active visitor pass" size={144} marginSize={4} />
                {result.passEmailScheduled && <p>Active pass queued for email.</p>}
              </div>}
              {!result.hostNotified && <p>Host notification could not be queued.</p>}
              <button className="button button--secondary print:hidden" onClick={() => openBadgeWindow(result.badgeHtml)}>
                <PrinterOutlined aria-hidden="true" /> Print Pass
              </button>
            </div>
          )}
        </Panel>
        <Panel title={`Currently inside ${branch?.name ?? ''}`} icon={<TeamOutlined />}
          actions={today.data && <span className="status-pill"><i /> {today.data.length} inside</span>}>
          <div className="presence-filter"><Field id="gate-division" label="Filter by Division/Department">
            <input id="gate-division" value={division} onChange={event => setDivision(event.target.value)} placeholder="All divisions/departments" />
          </Field></div>
          {checkout.isError && <Callout tone="error">Checkout failed. Please try again.</Callout>}
          <PresenceTable visitors={today.data ?? []} loading={today.isLoading} error={today.isError} action={(visitor) => (
            <button className="button button--secondary button--small" aria-label={`Check out ${visitor.visitor_name}`} disabled={checkout.isPending}
              onClick={() => checkout.mutate(visitor.visit_id)}>
              {checkout.isPending && checkout.variables === visitor.visit_id ? 'Checking out…' : 'Check out'}
            </button>
          )} />
        </Panel>
      </div>
      {branch && <Panel title="Gate approval queue" subtitle="Pending visits with the latest gate reminder first." icon={<TeamOutlined />}>
        {approvalQueue.isError && <Callout tone="error">Could not load the gate approval queue.</Callout>}
        {approvalQueue.isLoading && <p aria-live="polite">Loading pending visits…</p>}
        {approvalQueue.data?.length === 0 && <p>No visitors are waiting for approval.</p>}
        <ul className="gate-approval-list">{approvalQueue.data?.map(visit => <li key={visit.visitId}
          className={visit.remindedAt ? 'approval-card--reminded' : undefined}>
          <span><strong>{visit.visitor}</strong><small>{visit.host} · {new Date(visit.starts).toLocaleString('en-IN')}</small></span>
          {visit.remindedAt && <span className="registry-chip registry-chip--pending">Reminded</span>}
          <button type="button" className="button button--secondary button--small" disabled={reminder.isPending}
            onClick={() => reminder.mutate(visit.visitId)}>{visit.remindedAt ? 'Re-trigger approval reminder' : 'Trigger approval reminder'}</button>
        </li>)}</ul>
      </Panel>}
      {reviewed && <div className="review-stack"><GuardReview key={reviewed.review.visitId} review={reviewed.review}
        pending={doCheckIn.isPending} printPending={printPass.isPending}
        onPrintPass={personIndex => printPass.mutate({ personIndex })}
        onConfirm={gadgets => doCheckIn.mutate({ qrToken: reviewed.token, gadgets })} />
        {reviewed.review.status === 'PENDING_APPROVAL' && <Panel title="Awaiting approval" className="approval-reminder-panel"
          subtitle="Send an email reminder to the reviewer responsible for the current approval step.">
          <button type="button" className="button button--secondary" disabled={reminder.isPending}
            onClick={() => reminder.mutate(reviewed.review.visitId)}>
            {reminder.isPending ? 'Queueing reminder…' : reminder.isSuccess ? 'Re-trigger approval reminder' : 'Trigger approval reminder'}
          </button>
          {reminder.isSuccess && <p role="status">Reminder queued. Review the pass again after the approval is recorded.</p>}
          {reminder.isError && reminder.variables === reviewed.review.visitId && <Callout tone="error">{axios.isAxiosError(reminder.error)
            ? reminder.error.response?.data?.message ?? 'Could not queue the reminder.' : 'Could not queue the reminder.'}</Callout>}
        </Panel>}
      </div>}
    </>
  );
}

