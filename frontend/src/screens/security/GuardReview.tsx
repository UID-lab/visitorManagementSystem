import { IdentityImage, IdentityThumbnails } from '../../ui/IdentityThumbnails';
import { DeclaredGadgets, type Gadget } from '../../ui/EntryDetails';
import { GadgetCaptureFields } from '../../ui/GadgetCapture';
import { BookingSummary, type Booking } from '../../ui/BookingDetails';
import { useState } from 'react';
import { CheckCircleOutlined, IdcardOutlined, PrinterOutlined } from '@ant-design/icons';
import { Panel, StatusMessage } from '../../ui/components';
import { groupEntryBlocked } from '../../lib/groupApproval';

export interface Review extends Booking {
  visitId: string;
  status: string;
  source: 'PRE_REG' | 'WALK_IN';
  evidenceCount: number;
  noOfPersons?: number;
  identityMissing: boolean;
  branch: string;
  branchId: string;
  host: string;
  meeting?: { category: string; subject?: string; agenda?: string; location?: string };
  gadgets?: Gadget[];
  approvalPolicy?: string;
  scannedPerson?: { personIndex: number; name: string; visitorType: string };
  branchApproved?: boolean;
  starts: string;
  ends: string;
  fields: { key: string; submitted: string | null; stored: string | null; match: boolean | null }[];
  history: { id: string; status: string; purpose: string; scheduledStart: string; checkedInAt: string | null;
    checkedOutAt: string | null; division: string | null; host: string }[];
}

const labels: Record<string, string> = { fullName: 'Full name', phone: 'Phone', email: 'Email', company: 'Company', division: 'Division/Department', nationality: 'Nationality' };
const pretty = (value: string) => value.toLowerCase().replace(/_/g, ' ');
const dateTime = (date: string | null) => date ? new Date(date).toLocaleString('en-IN') : '—';

export function GuardReview({ review, onConfirm, pending, onPrintPass, printPending = false }: {
  review: Review; onConfirm: (gadgets: Gadget[]) => void; pending: boolean;
  onPrintPass?: (personIndex: number) => void; printPending?: boolean;
}) {
  const [showProfile, setShowProfile] = useState(false);
  const [gadgetsByPerson, setGadgetsByPerson] = useState<Record<number, Gadget[]>>({});
  const [gadgetPhotoBusyByPerson, setGadgetPhotoBusyByPerson] = useState<Record<number, boolean>>({});
  const gadgetPhotoBusy = Object.values(gadgetPhotoBusyByPerson).some(Boolean);
  const gadgetCount = review.noOfPersons ?? (review.companions?.length ?? 0) + 1;
  const gadgets = Object.entries(gadgetsByPerson).flatMap(([person, items]) => items.map(({ clientId, ...item }) => ({ ...item, personIndex: Number(person) })));
  const gadgetsComplete = gadgets.every(item => item.name.trim() && item.serialNumber.trim());
  const blockedGroup = groupEntryBlocked(review);
  const ready = ['INVITED', 'APPROVED'].includes(review.status) && !review.identityMissing && !blockedGroup;
  return <>
    <Panel title="Compare visitor details" subtitle={`${review.branch} · Host: ${review.host}`} icon={<IdcardOutlined />}>
      <IdentityThumbnails visitId={review.visitId} count={review.evidenceCount} />
      {review.identityMissing && <StatusMessage kind="error">Entry blocked. Reception must register this walk-in with all required identity images.</StatusMessage>}
      {blockedGroup && <StatusMessage kind="error">Entry blocked. This group visit is waiting for branch approval.</StatusMessage>}
      <section className="gate-gadget-section" aria-label="Optional visitor gadgets">
        {Array.from({ length: gadgetCount }, (_, index) => <GadgetCaptureFields key={index} personIndex={index} disabled={pending}
          visitorLabel={index === 0 ? review.fields.find(field => field.key === 'fullName')?.stored ?? 'Visitor 1' : review.companions?.[index - 1]?.fullName ?? ('Visitor ' + (index + 1))}
          value={gadgetsByPerson[index] ?? []}
          onChange={update => setGadgetsByPerson(previous => ({ ...previous, [index]: typeof update === 'function' ? update(previous[index] ?? []) : update }))}
              onBusy={busy => setGadgetPhotoBusyByPerson(previous => ({ ...previous, [index]: busy }))} />)}
      </section>
      <div className="comparison-grid" role="table" aria-label="Visitor details comparison">
        <div role="row" className="comparison-row comparison-head">
          <span role="columnheader">Field</span><span role="columnheader">Submitted</span>
          <span role="columnheader">Stored record</span><span role="columnheader">Result</span>
        </div>
        {review.fields.map(field => <div role="row" className="comparison-row" key={field.key}>
          <span role="rowheader">{labels[field.key]}</span><span role="cell">{field.submitted ?? '—'}</span><span role="cell">{field.stored ?? '—'}</span>
          <span role="cell"><span className={`comparison-result ${field.match === false ? 'comparison-result--mismatch' : field.match ? 'comparison-result--match' : ''}`}>
            {field.match === null ? 'No snapshot' : field.match ? 'Match' : 'Mismatch'}</span></span>
        </div>)}
      </div>
      {review.meeting && <p><strong>{review.meeting.subject || pretty(review.meeting.category)}</strong>
        {review.meeting.agenda && <> · {review.meeting.agenda}</>}
        {review.meeting.location && <> · {review.meeting.location}</>}</p>}
      <BookingSummary {...review} />
      <DeclaredGadgets gadgets={review.gadgets} />
      <p className="muted review-date">Scheduled {dateTime(review.starts)} – {dateTime(review.ends)} · {pretty(review.status)}</p>
      <div className="button-group">
        <button type="button" className="button button--secondary" aria-expanded={showProfile} aria-controls="visitor-profile"
          onClick={() => setShowProfile(!showProfile)}>{showProfile ? 'Close visitor profile' : 'Open visitor profile'}</button>
        {ready && onPrintPass && Array.from({ length: gadgetCount }, (_, index) => {
          const name = index === 0 ? review.fields.find(field => field.key === 'fullName')?.stored ?? 'Visitor 1'
            : review.companions?.[index - 1]?.fullName ?? ('Visitor ' + (index + 1));
          return <button key={index} type="button" className="button button--secondary" disabled={pending || printPending}
            aria-label={`Print Pass for ${name}`} onClick={() => onPrintPass(index)}>
            <PrinterOutlined aria-hidden="true" /> Print Pass{gadgetCount > 1 ? ` — ${name}` : ''}
          </button>;
        })}
        <button type="button" className="button button--primary" disabled={!ready || pending || !gadgetsComplete || gadgetPhotoBusy} onClick={() => { if (!gadgetPhotoBusy) onConfirm(gadgets); }}>
          <CheckCircleOutlined aria-hidden="true" /> {pending ? 'Checking in…' : 'Confirm check-in'}
        </button>
      </div>
    </Panel>
    <section id="visitor-profile" hidden={!showProfile}>
      {showProfile && <Panel title={review.fields.find(field => field.key === 'fullName')?.stored ?? 'Visitor profile'}
        subtitle="Stored details and past visits at this branch" icon={<IdcardOutlined />}>
        <dl className="profile-details">
          {review.fields.map(field => <div key={field.key}><dt>{labels[field.key]}</dt><dd>{field.stored ?? '—'}</dd></div>)}
        </dl>
        {Array.from({ length: review.evidenceCount }, (_, index) => <section key={index}>
          <h3>{index === 0 ? 'Group lead identity evidence' : review.companions?.[index - 1]?.fullName ?? `Visitor ${index + 1}`}</h3>
          <div className="identity-full-grid"><IdentityImage visitId={review.visitId} person={index} kind="face" />
            <IdentityImage visitId={review.visitId} person={index} kind="government-id" /></div>
        </section>)}
        <h3>Visit history</h3>
        {review.history.length === 0 ? <StatusMessage>No other visits recorded at this branch.</StatusMessage>
          : <ul className="visit-history">{review.history.map(visit => <li key={visit.id}>
            <strong>{pretty(visit.purpose)} · {dateTime(visit.scheduledStart)}</strong>
            <span>{visit.host} · {visit.division || 'Division/Department unspecified'} · {pretty(visit.status)}</span>
            <span>In {dateTime(visit.checkedInAt)} · Out {dateTime(visit.checkedOutAt)}</span>
          </li>)}</ul>}
      </Panel>}
    </section>
  </>;
}
