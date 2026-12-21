import { refreshVisitLists } from '../../lib/visitQueries';
import { BookingSummary, type Booking } from '../../ui/BookingDetails';
import { toast } from '../../ui/Toast';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { IdentityThumbnails } from '../../ui/IdentityThumbnails';
import { nationalityName } from '../../ui/VisitorPhoneFields';
import { MailOutlined, PhoneOutlined, PlusOutlined, SearchOutlined, TeamOutlined, LaptopOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { BranchField, WorkspaceSelect } from '../../ui/Controls';
import { DeclaredGadgets, type Gadget } from '../../ui/EntryDetails';
import { Field, PageHeader, StatusMessage } from '../../ui/components';

interface Step extends Booking {
  canDecide: boolean; visitStatus: string;
  remindedAt?: string | null;
  visitId: string; starts: string; ends: string; approvalStage?: string; evidenceCount: number;
  branchCode?: string; hostDepartment?: string;
  email?: string; phone?: string; nationality?: string; company?: string; division?: string;
  id: string; visitor: string; host: string; category: string; requiresGadgetReview: boolean;
  meeting?: { subject?: string; agenda?: string; location?: string };
  gadgets?: Gadget[];
}

export function Approvals() {
  const { data } = useWorkspace();
  const [branchId, setBranchId] = useState('');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'pending' | 'upcoming' | 'decisions'>('pending');
  const branches = eligibleBranches(data?.branches, 'visit.approve');
  const branch = branches.find(item => item.id === branchId) ?? branches[0];
  const superAdmin = Boolean(data?.isSuperAdmin);
  const queryBranchId = superAdmin ? branchId === 'all' ? undefined : branchId || undefined : branch?.id;
  const pending = useQuery({
    queryKey: ['approvals', queryBranchId],
    enabled: Boolean(queryBranchId) || superAdmin,
    refetchInterval: 2500,
    queryFn: () => api.get<Step[]>('/approvals/pending', { params: { branchId: queryBranchId, includeTracked: true } }).then(result => result.data),
  });

  const term = search.trim().toLowerCase();
  const waitingCount = pending.data?.filter(step => step.visitStatus === 'PENDING_APPROVAL').length;
  const visible = pending.data?.filter(step =>
    (view === 'decisions' ? step.visitStatus !== 'PENDING_APPROVAL'
      : step.visitStatus === 'PENDING_APPROVAL' && (view !== 'upcoming' || Date.parse(step.starts) > Date.now())) && (!term ||
      [step.visitor, step.host, step.company, step.division].some(value => value?.toLowerCase().includes(term))));
  return <div className="approval-screen">
    <div className="approval-heading">
      <PageHeader title="Visit approvals" description={superAdmin ? 'Review host and approver activity across all branches.' : 'Review visit requests assigned to you and confirm declared equipment before entry.'} />
      <div className="approval-toolbar">
        <Field id="approval-search" label="Search pending approvals">
          <div className="registry-search"><SearchOutlined aria-hidden="true" /><input id="approval-search" value={search}
            placeholder="Search by visitor or host…" onChange={event => setSearch(event.target.value)} /></div>
        </Field>
        <div className="approval-views" role="group" aria-label="Approval view">
          <button type="button" aria-pressed={view === 'pending'} onClick={() => setView('pending')}>All pending{waitingCount === undefined ? '' : ` (${waitingCount})`}</button>
          <button type="button" aria-pressed={view === 'upcoming'} onClick={() => setView('upcoming')}>Upcoming</button>
          <button type="button" aria-pressed={view === 'decisions'} onClick={() => setView('decisions')}>Recent decisions</button>
          <Link to="/approvals/history">History</Link>
        </div>
        {superAdmin && branches.length > 1 ? <Field id="approval-branch" label="Branch"><WorkspaceSelect id="approval-branch" value={branchId || 'all'}
          options={[{ value: 'all', label: 'All branches' }, ...branches.map(item => ({ value: item.id, label: item.name }))]} onChange={setBranchId} /></Field>
          : branches.length > 1 && <BranchField id="approval-branch" branches={branches} value={branch?.id ?? ''} onChange={setBranchId} />}
      </div>
    </div>
    <div className="review-stack">
      {pending.isLoading && <StatusMessage kind="loading">Loading visit approvals…</StatusMessage>}
      {pending.isError && <StatusMessage kind="error">Could not load visit approvals.</StatusMessage>}
      {pending.data?.length === 0 && <StatusMessage>No visits are waiting for you.</StatusMessage>}
      {Boolean(pending.data?.length) && !visible?.length && <StatusMessage>No visits match this view.</StatusMessage>}
      {visible?.map(step => <ApprovalCard key={step.visitId + step.id} step={step} />)}
    </div>
  </div>;
}

function ApprovalCard({ step }: { step: Step }) {
  const client = useQueryClient();
  const [checked, setChecked] = useState<string[]>([]);
  const reviewed = !step.requiresGadgetReview || checked.length === (step.gadgets?.length ?? 0);
  const decision = useMutation({
    mutationFn: (action: 'APPROVED' | 'REJECTED') => api.post(`/approvals/${step.id}/decide`, {
      decision: action, gadgetsReviewed: step.requiresGadgetReview && reviewed,
    }),
    onSuccess: ({ data }, action) => {
      void refreshVisitLists(client);
      toast(action === 'APPROVED' ? data.visitApproved ? 'Visit approved.' : 'Approval recorded. Waiting for the next reviewer.' : 'Visit rejected.', action === 'APPROVED' ? 'success' : 'error');
    },
    meta: { errorToast: 'Could not save the approval decision.' },
  });

  const start = new Date(step.starts);
  const end = new Date(step.ends);
  const time = { hour: 'numeric', minute: '2-digit' } as const;
  const scheduled = `${start.toLocaleDateString('en-IN', { dateStyle: 'medium' })} · ${start.toLocaleTimeString('en-IN', time)}–${end.toLocaleTimeString('en-IN', time)}`;
  return <article className={`approval-record${step.remindedAt ? ' approval-card--reminded' : ''}`}>
    <div className="approval-person">
      <IdentityThumbnails visitId={step.visitId} count={step.evidenceCount} showPlaceholder />
      <div className="approval-contact">
        <h2>{step.visitor}</h2>
        {step.nationality && <span className="registry-chip registry-chip--info">{step.nationality === 'IN' ? 'Indian national' : `Foreign national · ${nationalityName(step.nationality)}`}</span>}
        {step.phone && <p><PhoneOutlined aria-hidden="true" /> {step.phone}</p>}
        {step.email && <p><MailOutlined aria-hidden="true" /> {step.email}</p>}
        {step.company && <p><TeamOutlined aria-hidden="true" /> {step.company}</p>}
        {step.division && <p>{step.division}</p>}
      </div>
    </div>
    <div className="approval-facts">
      <dl>
        <div><dt>Host</dt><dd className="approval-host">{step.host}
          {step.branchCode && <span className="registry-chip">{[step.branchCode, step.hostDepartment].filter(Boolean).join(' · ')}</span>}
        </dd></div>
        <div><dt>Visit purpose</dt><dd>{step.category.replace(/_/g, ' ')}{step.meeting?.subject && <> · {step.meeting.subject}</>}</dd></div>
        <div><dt>Scheduled date and time</dt><dd>{scheduled}</dd></div>
        {step.meeting?.location && <div><dt>Location</dt><dd>{step.meeting.location}</dd></div>}
        {step.meeting?.agenda && <div><dt>Agenda</dt><dd>{step.meeting.agenda}</dd></div>}
      </dl>
      <BookingSummary {...step} />
      {Boolean(step.gadgets?.length) && <div className="approval-equipment">
        <span>Declared equipment</span>
        <ul>{step.gadgets?.map(gadget => <li key={gadget.serialNumber}><LaptopOutlined aria-hidden="true" /> {gadget.name} · {gadget.serialNumber}</li>)}</ul>
        {step.gadgets?.some(gadget => gadget.picture) && <details><summary>View equipment photos</summary><DeclaredGadgets gadgets={step.gadgets} /></details>}
      </div>}
      {step.requiresGadgetReview && <fieldset className="gadget-review"><legend>Confirm each gadget reviewed</legend>
        {step.gadgets?.map(gadget => <label key={gadget.serialNumber}>
          <input type="checkbox" checked={checked.includes(gadget.serialNumber)} onChange={event => setChecked(
            event.target.checked ? [...checked, gadget.serialNumber] : checked.filter(serial => serial !== gadget.serialNumber),
          )} />
          {gadget.name} · {gadget.serialNumber}
        </label>)}
      </fieldset>}
    </div>
    <div className="approval-actions">
      <span className={`registry-chip${step.visitStatus === 'PENDING_APPROVAL' ? ' registry-chip--pending' : ''}`}>
        {step.visitStatus === 'PENDING_APPROVAL' ? step.approvalStage === 'HOST' ? 'Pending host approval' : 'Pending branch approval'
          : step.visitStatus.replace(/_/g, ' ').toLowerCase().replace(/^./, letter => letter.toUpperCase())}
      </span>
      {step.remindedAt && <span className="approval-reminder-label" role="status" title={new Date(step.remindedAt).toLocaleString('en-IN')}>
        <i aria-hidden="true" /> Gate reminder
      </span>}
      {step.canDecide && <div className="button-group">
        <button type="button" className="button button--primary" disabled={!reviewed || decision.isPending} onClick={() => decision.mutate('APPROVED')}><PlusOutlined aria-hidden="true" /> Approve visit</button>
        <button type="button" className="button button--secondary" disabled={decision.isPending} onClick={() => decision.mutate('REJECTED')}>Reject visit</button>
      </div>}
    </div>
  </article>;
}
