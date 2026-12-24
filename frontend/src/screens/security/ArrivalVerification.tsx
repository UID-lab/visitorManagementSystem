import { useEffect, useRef, useState } from 'react';
import { CheckCircleOutlined, IdcardOutlined, PrinterOutlined } from '@ant-design/icons';
import { BookingSummary } from '../../ui/BookingDetails';
import { Callout, Panel } from '../../ui/components';
import { IdentityCapture, type IdentityEvidence } from '../../ui/IdentityCapture';
import type { Review } from './GuardReview';
import { GadgetCaptureFields } from '../../ui/GadgetCapture';
import { DeclaredGadgets, type Gadget } from '../../ui/EntryDetails';
import { groupEntryBlocked } from '../../lib/groupApproval';

export function ArrivalVerification({ review, pending, onConfirm, onPrintPass, printPending = false }: {
  review: Review; pending: boolean; onConfirm: (evidence: IdentityEvidence[], gadgets: Gadget[]) => void;
  onPrintPass?: (personIndex: number, facePhoto?: string) => void; printPending?: boolean;
}) {
  const [captures, setCaptures] = useState<Record<number, Partial<IdentityEvidence>>>({});
  const [gadgetsByPerson, setGadgetsByPerson] = useState<Record<number, Gadget[]>>({});
  const [gadgetPhotoBusyByPerson, setGadgetPhotoBusyByPerson] = useState<Record<number, boolean>>({});
  const gadgetPhotoBusy = Object.values(gadgetPhotoBusyByPerson).some(Boolean);
  const heading = useRef<HTMLDivElement>(null);
  const names = [review.fields.find(field => field.key === 'fullName'), ...(review.companions ?? [])];
  const count = review.noOfPersons ?? names.length;
  const evidence = Array.from({ length: count }, (_, index) => captures[index]);
  const complete = evidence.every((item): item is IdentityEvidence => Boolean(item?.face && item?.governmentId));
  const gadgets = Object.entries(gadgetsByPerson).flatMap(([person, items]) => items.map(({ clientId, ...item }) => ({ ...item, personIndex: Number(person) })));
  const gadgetsComplete = gadgets.every(item => item.name.trim() && item.serialNumber.trim());
  const blockedGroup = groupEntryBlocked(review);
  const permitted = ['PENDING_APPROVAL', 'INVITED', 'APPROVED'].includes(review.status) && !blockedGroup;
  const field = (key: string) => {
    const value = review.fields.find(item => item.key === key);
    return value?.submitted ?? value?.stored ?? '';
  };
  const email = field('email');

  useEffect(() => { heading.current?.focus(); }, []);

  const facts = [
    ['Visitor name', field('fullName')], ['Visitor email', email], ['Phone number', field('phone')],
    ['Company / organization', field('company')], ['Pre-registered host', review.host], ['Branch / location', [review.branch, review.meeting?.location].filter(Boolean).join(' · ')],
    ['Scheduled visit', [review.starts, review.ends].map(date => new Date(date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })).join(' – ')],
    ['Purpose of visit', review.meeting?.subject || review.meeting?.category],
    ['Declared equipment', review.gadgets?.map(item => `${item.name} · ${item.serialNumber}`).join(', ')],
  ];

  return <div ref={heading} tabIndex={-1} className="arrival-verification">
    <Callout>Capture a face photo and government ID for each visitor to verify entry at the gate. Group visits must be approved before entry.</Callout>
    <Panel title="Pre-Registered Visitor Scan & Verification" icon={<IdcardOutlined />}>
      <div className="arrival-record-status">
        <strong>Scanned visitor record</strong>
        <span>{permitted ? 'Pre-registered · Verification pending' : review.status.toLowerCase().replace(/_/g, ' ')}</span>
      </div>
      <dl className="arrival-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
      <BookingSummary {...review} />
      {blockedGroup && <Callout tone="error">Entry blocked. This group visit is waiting for branch approval.</Callout>}
      {permitted && <>
        <section className="arrival-captures" aria-labelledby="arrival-capture-heading">
          <h3 id="arrival-capture-heading">Required gate captures</h3>
          {evidence.map((item, index) => <div key={index} className="arrival-person">
            {count > 1 && <h4>{index === 0 ? field('fullName') : review.companions?.[index - 1]?.fullName ?? `Visitor ${index + 1}`}</h4>}
            <IdentityCapture id={`arrival-identity-${index}`} atGate value={item}
              onChange={patch => setCaptures(previous => ({ ...previous, [index]: { ...previous[index], ...patch } }))} />
            <GadgetCaptureFields personIndex={index} disabled={pending}
              visitorLabel={index === 0 ? field('fullName') : review.companions?.[index - 1]?.fullName ?? `Visitor ${index + 1}`}
              value={gadgetsByPerson[index] ?? []}
              onChange={update => setGadgetsByPerson(previous => ({ ...previous, [index]: typeof update === 'function' ? update(previous[index] ?? []) : update }))}
              onBusy={busy => setGadgetPhotoBusyByPerson(previous => ({ ...previous, [index]: busy }))} />
          </div>)}
        </section>
        <DeclaredGadgets gadgets={review.gadgets} />
        {!email && <Callout tone="error">Visitor email is required before entry.</Callout>}
        {['APPROVED', 'INVITED'].includes(review.status) && onPrintPass && <div className="button-group">
          {evidence.map((item, index) => {
            const name = index === 0 ? field('fullName') : review.companions?.[index - 1]?.fullName ?? `Visitor ${index + 1}`;
            return <button key={index} type="button" className="button button--secondary" disabled={pending || printPending}
              aria-label={`Print Pass for ${name}`} onClick={() => onPrintPass(index, item?.face)}>
              <PrinterOutlined aria-hidden="true" /> Print Pass{count > 1 ? ` — ${name}` : ''}
            </button>;
          })}
        </div>}
        <button className="button button--primary arrival-confirm" type="button" disabled={pending || !complete || !gadgetsComplete || gadgetPhotoBusy || !email}
          onClick={() => { if (complete && gadgetsComplete && !gadgetPhotoBusy) onConfirm(evidence, gadgets); }}>
          <CheckCircleOutlined aria-hidden="true" /> {pending ? 'Issuing pass…' : 'Generate Pass & Allow Inside'}
        </button>
        {email && <p className="muted arrival-email">The active pass will be emailed to {email}.</p>}
      </>}
    </Panel>
  </div>;
}
