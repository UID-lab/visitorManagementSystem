import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Modal } from 'antd';
import { api } from '../../lib/api';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { BookingSummary, type Booking } from '../../ui/BookingDetails';
import { BranchField, WorkspaceSelect } from '../../ui/Controls';
import { IdentityImage, IdentityThumbnails } from '../../ui/IdentityThumbnails';
import { Field, PageHeader, Panel, StatusMessage } from '../../ui/components';
import { nationalityName } from '../../ui/VisitorPhoneFields';

const statuses = ['INVITED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CHECKED_IN', 'CHECKED_OUT', 'EXPIRED', 'CANCELLED'];
const label = (status: string) => ({
  INVITED: 'Pre-registered', PENDING_APPROVAL: 'Awaiting approval', CHECKED_IN: 'Inside', CHECKED_OUT: 'Checked out',
}[status] ?? status.charAt(0) + status.slice(1).toLowerCase());
const timestamp = (date?: string) => date ? new Date(date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
interface Visit extends Booking {
  id: string; status: string; visitor: string; company?: string; phone?: string; nationality?: string;
  host: string; division?: string; badgeNo?: string; starts: string; checkedInAt?: string; checkedOutAt?: string;
  gadgetCount?: number; evidenceCount: number; meeting?: { subject?: string; agenda?: string; location?: string };
}
type Result = { rows: Visit[]; total: number; inside: number; approved: number; invited: number; pageSize: number };

export function VisitorDirectory() {
  const { data: workspace } = useWorkspace();
  const branches = eligibleBranches(workspace?.branches, 'visitor.directory');
  const [branchId, setBranchId] = useState('');
  const branch = branches.find(item => item.id === branchId) ?? branches[0];
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Visit>();
  const directory = useQuery({
    queryKey: ['visitor-directory', branch?.id, page, search, status], enabled: Boolean(branch),
    queryFn: () => api.get<Result>('/visits/directory', { params: { branchId: branch?.id, page, search, status } }).then(reply => reply.data),
  });
  const result = directory.data;
  const lastPage = Math.max(1, Math.ceil((result?.total ?? 0) / (result?.pageSize ?? 12)));
  return <>
    <PageHeader title="Visitor directory" description="Review registration, identity evidence and entry status at your branch." />
    <div className="form-grid directory-filters">
      <Field id="directory-search" label="Search visitors">
        <input id="directory-search" placeholder="Name, company, host or badge" value={search} maxLength={120}
          onChange={event => { setSearch(event.target.value); setPage(1); }} />
      </Field>
      <BranchField id="directory-branch" branches={branches} value={branch?.id ?? ''}
        onChange={id => { setBranchId(id); setPage(1); }} />
      <Field id="directory-status" label="Entry status">
        <WorkspaceSelect id="directory-status" value={status || "ANY"} onChange={value => { setStatus(value === "ANY" ? "" : value); setPage(1); }}
          options={[{ value: 'ANY', label: 'All statuses' }, ...statuses.map(value => ({ value, label: label(value) }))]}
          />
      </Field>
    </div>
    {directory.isPending && <StatusMessage kind="loading">Loading visits…</StatusMessage>}
    {directory.isError && <StatusMessage kind="error">Could not load this visitor directory.</StatusMessage>}
    {result && <>
      <div className="directory-kpis">
        {[['Matching visits', result.total], ['Currently inside', result.inside], ['Approved', result.approved], ['Pre-registered', result.invited]].map(([name, value]) =>
          <div className="directory-kpi" key={name}><span>{name}</span><strong>{value}</strong></div>)}
      </div>
      <Panel title={branch?.name ?? 'Visits'} subtitle="Newest registrations first">
        {result.rows.length ? <div className="table-scroll"><table className="ops-table directory-table">
          <thead><tr><th>Identity evidence</th><th>Visitor & company</th><th>Contact & nationality</th><th>Host & division</th>
            <th>Check-in / out</th><th>Equipment & pass</th><th>Entry clearance</th></tr></thead>
          <tbody>{result.rows.map(visit => <tr key={visit.id}>
            <td><IdentityThumbnails visitId={visit.id} count={visit.evidenceCount} /></td>
            <td><strong>{visit.visitor}</strong><small>{visit.company ?? '—'}</small></td>
            <td>{visit.phone ?? '—'}<small>{visit.nationality ? nationalityName(visit.nationality) : '—'}</small></td>
            <td>{visit.host}<small>{visit.division ?? '—'}</small></td>
            <td>{timestamp(visit.checkedInAt)}<small>{visit.checkedOutAt ? 'Out ' + timestamp(visit.checkedOutAt) : '—'}</small></td>
            <td>{visit.gadgetCount ? `${visit.gadgetCount} declared` : 'No equipment'}<small>{visit.badgeNo ?? 'No badge'}</small></td>
            <td><span className="directory-status">{label(visit.status)}</span>
              <button type="button" className="button button--secondary" onClick={() => setSelected(visit)} aria-label={'View details for ' + visit.visitor}>View details</button></td>
          </tr>)}</tbody>
        </table></div> : <StatusMessage>No visits match these filters.</StatusMessage>}
        <div className="directory-pagination">
          <span>Page {page} of {lastPage} · {result.total} visits</span>
          <div className="button-group">
            <button type="button" className="button button--secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button type="button" className="button button--secondary" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      </Panel>
    </>}
    {selected && <Modal open title={selected.visitor} onCancel={() => setSelected(undefined)} footer={null} width={720}>
      <p>{label(selected.status)} · {selected.host} · {timestamp(selected.starts)}</p>
      <dl className="booking-review-grid">
        <div><dt>Meeting subject</dt><dd>{selected.meeting?.subject ?? '—'}</dd></div>
        <div><dt>Location</dt><dd>{selected.meeting?.location ?? '—'}</dd></div>
        <div><dt>Agenda</dt><dd>{selected.meeting?.agenda ?? '—'}</dd></div>
      </dl>
      <BookingSummary {...selected} />
      {Array.from({ length: Number(selected.evidenceCount) }, (_, index) => <section key={index}>
        <h3>{index === 0 ? selected.visitor : selected.companions?.[index - 1]?.fullName ?? `Visitor ${index + 1}`}</h3>
        <div className="identity-full-grid"><IdentityImage visitId={selected.id} person={index} kind="face" />
          <IdentityImage visitId={selected.id} person={index} kind="government-id" /></div>
      </section>)}
      {selected.status === 'PENDING_APPROVAL' && branch?.permissions.includes('visit.approve') && <Link to="/approvals">Open visit approvals</Link>}
    </Modal>}
  </>;
}
