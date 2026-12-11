import { BookingSummary, type Booking } from '../../ui/BookingDetails';
import { toast } from '../../ui/Toast';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { IdentityThumbnails } from '../../ui/IdentityThumbnails';
import { nationalityName } from '../../ui/VisitorPhoneFields';
import { SafetyCertificateOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { BranchField } from '../../ui/Controls';
import { DeclaredGadgets, type Gadget } from '../../ui/EntryDetails';
import { Field, PageHeader, Panel, StatusMessage } from '../../ui/components';

interface Step extends Booking {
  remindedAt?: string | null;
  visitId: string; starts: string; ends: string; approvalStage?: string; evidenceCount: number;
  email?: string; phone?: string; nationality?: string; company?: string; division?: string;
  id: string; visitor: string; host: string; category: string; requiresGadgetReview: boolean;
  meeting?: { subject?: string; agenda?: string; location?: string };
  gadgets?: Gadget[];
}

export function Approvals() {
  const { data } = useWorkspace();
  const [branchId, setBranchId] = useState('');
  const [search, setSearch] = useState('');
  const branches = eligibleBranches(data?.branches, 'visit.approve');
  const branch = branches.find(item => item.id === branchId) ?? branches[0];
  const pending = useQuery({
    queryKey: ['approvals', branch?.id],
    enabled: Boolean(branch),
    refetchInterval: 10_000,
    queryFn: () => api.get<Step[]>('/approvals/pending', { params: { branchId: branch?.id } }).then(result => result.data),
  });

  const term = search.trim().toLowerCase();
  const visible = pending.data?.filter(step => [step.visitor, step.host, step.company, step.division]
    .some(value => value?.toLowerCase().includes(term)));
  return <>
    <PageHeader title="Visit approvals" description="Review visit requests assigned to you and confirm declared equipment before entry." />
    <div className="form-grid directory-filters">
      <Field id="approval-search" label="Search pending approvals">
        <input id="approval-search" value={search} placeholder="Visitor, host, company or division"
          onChange={event => setSearch(event.target.value)} />
      </Field>
      <BranchField id="approval-branch" branches={branches} value={branch?.id ?? ''} onChange={setBranchId} />
      <Link className="button button--secondary" to="/approvals/history">Approval history</Link>
    </div>
    <div className="review-stack">
      {pending.isLoading && <StatusMessage kind="loading">Loading visit approvals…</StatusMessage>}
      {pending.isError && <StatusMessage kind="error">Could not load visit approvals.</StatusMessage>}
      {pending.data?.length === 0 && <StatusMessage>No visits are waiting for you.</StatusMessage>}
      {term && pending.data?.length && !visible?.length ? <StatusMessage>No pending approvals match your search.</StatusMessage> : null}
      {visible?.map(step => <ApprovalCard key={step.id} step={step} refresh={() => pending.refetch()} />)}
    </div>
  </>;
}

function ApprovalCard({ step, refresh }: { step: Step; refresh: () => void }) {
  const [checked, setChecked] = useState<string[]>([]);
  const reviewed = !step.requiresGadgetReview || checked.length === (step.gadgets?.length ?? 0);
  const decision = useMutation({
    mutationFn: (action: 'APPROVED' | 'REJECTED') => api.post(`/approvals/${step.id}/decide`, {
      decision: action, gadgetsReviewed: step.requiresGadgetReview && reviewed,
    }),
    onSuccess: (_response, action) => {
      refresh();
      toast(action === 'APPROVED' ? 'Visit approved.' : 'Visit rejected.', action === 'APPROVED' ? 'success' : 'error');
    },
    meta: { errorToast: 'Could not save the approval decision.' },
  });

  const starts = new Date(step.starts).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const ends = new Date(step.ends).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return <Panel title={step.visitor} icon={<SafetyCertificateOutlined />}
    className={step.remindedAt ? 'approval-card--reminded' : undefined}
    actions={step.remindedAt && <span className="approval-reminder-label" role="status" title={new Date(step.remindedAt).toLocaleString('en-IN')}>
      <i aria-hidden="true" /> Gate reminder · Pending
    </span> || <span className="directory-status">{step.approvalStage === 'HOST' ? 'Pending host approval' : 'Pending branch approval'}</span>}>
    <div className="approval-identity-grid">
      <div className="approval-contact">
        <IdentityThumbnails visitId={step.visitId} count={step.evidenceCount} />
        {step.nationality && <p>{nationalityName(step.nationality)}</p>}
        {step.phone && <p>{step.phone}</p>}
        {step.email && <p>{step.email}</p>}
        {step.company && <p>{step.company}</p>}
        {step.division && <p>{step.division}</p>}
      </div>
      <div className="approval-contact">
        <p><strong>Host</strong> · {step.host}</p>
        <p><strong>Purpose</strong> · {step.category.replace(/_/g, ' ')}{step.meeting?.subject && <> · {step.meeting.subject}</>}</p>
        <p><strong>Scheduled</strong> · {starts}–{ends}</p>
        {step.meeting?.location && <p><strong>Location</strong> · {step.meeting.location}</p>}
        {step.meeting?.agenda && <p><strong>Agenda</strong> · {step.meeting.agenda}</p>}
        <BookingSummary {...step} />
        <DeclaredGadgets gadgets={step.gadgets} />
      </div>
    </div>
    {step.requiresGadgetReview && <fieldset className="gadget-review"><legend>Confirm each gadget reviewed</legend>
      {step.gadgets?.map((gadget, index) => <label key={gadget.serialNumber}>
        <input type="checkbox" checked={checked.includes(gadget.serialNumber)} onChange={event => setChecked(
          event.target.checked ? [...checked, gadget.serialNumber] : checked.filter(serial => serial !== gadget.serialNumber),
        )} />
        {String(index + 1).padStart(2, '0')} - {gadget.name} · {gadget.serialNumber}
      </label>)}
    </fieldset>}
    <div className="button-group">
      <button type="button" className="button button--primary" disabled={!reviewed || decision.isPending} onClick={() => decision.mutate('APPROVED')}>Approve visit</button>
      <button type="button" className="button button--secondary" disabled={decision.isPending} onClick={() => decision.mutate('REJECTED')}>Reject visit</button>
    </div>
  </Panel>;
}
