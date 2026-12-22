import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ConfigProvider, Modal, theme } from 'antd';
import { LaptopOutlined, SearchOutlined, StopOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { BookingSummary, type Booking } from '../../ui/BookingDetails';
import { DeclaredGadgets, type Gadget } from '../../ui/EntryDetails';
import { BranchField, WorkspaceSelect } from '../../ui/Controls';
import { IdentityImage, IdentityThumbnails } from '../../ui/IdentityThumbnails';
import { Field, PageHeader, StatusMessage } from '../../ui/components';
import { CountryFlag } from '../../ui/CountryFlag';
import { useTheme } from '../../ui/Theme';
import { nationalityName } from '../../ui/VisitorPhoneFields';

const statuses = ['INVITED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CHECKED_IN', 'CHECKED_OUT', 'EXPIRED', 'CANCELLED'];
const label = (status: string) => ({
  INVITED: 'Pre-registered', PENDING_APPROVAL: 'Awaiting clearance', CHECKED_IN: 'Inside', CHECKED_OUT: 'Checked out',
}[status] ?? status.charAt(0) + status.slice(1).toLowerCase());
const timestamp = (date?: string) => date ? new Date(date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const clock = (date: string) => new Date(date).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
function timeInside(start: string, end?: string) {
  const minutes = Math.max(0, Math.floor(((end ? Date.parse(end) : Date.now()) - Date.parse(start)) / 60_000));
  const hours = Math.floor(minutes / 60);
  return [hours ? `${hours}h` : '', `${minutes % 60}m`].filter(Boolean).join(' ');
}
const tone = (status: string) => ['CHECKED_IN', 'APPROVED'].includes(status) ? 'success' :
  status === 'PENDING_APPROVAL' ? 'pending' : status === 'REJECTED' ? 'danger' : 'neutral';
interface Visit extends Booking {
  id: string; status: string; source?: 'PRE_REG' | 'WALK_IN'; visitor: string; visitorType?: string; company?: string; phone?: string; email?: string; nationality?: string;
  host: string; division?: string; badgeNo?: string; starts: string; checkedInAt?: string; checkedOutAt?: string;
  gadgetNames?: string[]; gadgets?: Gadget[]; gadgetCount?: number; evidenceCount: number; meeting?: { subject?: string; agenda?: string; location?: string };
}
type Result = { rows: Visit[]; total: number; inside: number; approved: number; invited: number; pageSize: number };

export function VisitorDirectory() {
  const { dark } = useTheme();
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
  return <div className="visitor-directory">
    <PageHeader title="Visitor Directory" description="Review registration, identity evidence and entry status at your branch." />
    <div className="form-grid directory-filters">
      <Field id="directory-search" label="Search visitors">
        <div className="registry-search"><SearchOutlined aria-hidden="true" /><input id="directory-search" placeholder="Name, company, host or badge" value={search} maxLength={120}
          onChange={event => { setSearch(event.target.value); setPage(1); }} /></div>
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
      <section className="directory-list" aria-label={`Visits at ${branch?.name ?? 'this branch'}`}>
        {result.rows.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Visitor records"><table className="ops-table directory-table">
          <thead><tr><th>Identity evidence</th><th>Visitor & company</th><th>Contact & nationality</th><th>Host & Division/Department</th>
            <th>Check-in / out</th><th>Equipment & pass</th><th>Entry clearance</th></tr></thead>
          <tbody>{result.rows.map(visit => <tr key={visit.id}>
            <td><IdentityThumbnails visitId={visit.id} count={visit.evidenceCount} showPlaceholder /></td>
            <td><strong>{visit.visitor}</strong>{visit.source && <span className="registry-chip">{visit.source === 'WALK_IN' ? 'Walk-in' : 'Pre-registered'}</span>}{visit.visitorType && <span className="registry-chip">{visit.visitorType}</span>}{visit.company && <span className="registry-chip">{visit.company}</span>}</td>
            <td>{visit.phone && <div className="directory-phone">{visit.nationality && <CountryFlag country={visit.nationality} />}<span>{visit.phone}</span></div>}
              {visit.nationality && <span className="registry-chip">{nationalityName(visit.nationality)}</span>}
              {!visit.nationality && !visit.phone && '—'}</td>
            <td>{visit.host}{visit.division && <small>{visit.division}</small>}</td>
            <td>{visit.checkedInAt ? <><time dateTime={visit.checkedInAt}>{clock(visit.checkedInAt)}</time>
              <small>{visit.checkedOutAt ? `Out ${clock(visit.checkedOutAt)} · ${timeInside(visit.checkedInAt, visit.checkedOutAt)} inside` : `${timeInside(visit.checkedInAt)} ago`}</small></>
              : <><span>{visit.source === 'WALK_IN' ? 'Walk-in' : visit.source === 'PRE_REG' ? 'Pre-registered' : '—'}</span>{visit.status === 'INVITED' && <small>{timestamp(visit.starts)}</small>}</>}</td>
            <td><div className="directory-equipment">
              {visit.gadgetCount ? <><LaptopOutlined aria-hidden="true" /> {visit.gadgets?.length ? visit.gadgets.map(item => item.name).join(', ') : `${visit.gadgetCount} declared`}</>
                : <><StopOutlined aria-hidden="true" /> No equipment</>}
            </div>{visit.badgeNo && <small>{visit.badgeNo}</small>}</td>
            <td><span className={`registry-chip registry-chip--${tone(visit.status)} directory-clearance`}>{label(visit.status)}</span>
              <button type="button" className="button button--secondary directory-detail" onClick={() => setSelected(visit)} aria-label={'View details for ' + visit.visitor}>View details</button></td>
          </tr>)}</tbody>
        </table></div> : <StatusMessage>No visits match these filters.</StatusMessage>}
        <div className="directory-pagination">
          <span>Page {page} of {lastPage} · {result.total} visits</span>
          <div className="button-group">
            <button type="button" className="button button--secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button type="button" className="button button--secondary" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      </section>
    </>}
    {selected && <ConfigProvider theme={{ algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm }}><Modal open title={<span className="visitor-detail-title">{selected.visitor}<small>{selected.company ?? 'Visitor record'} · {selected.badgeNo ?? 'Badge pending'}</small></span>} onCancel={() => setSelected(undefined)} footer={null} width={900} className="visitor-detail-modal">
      <div className="visitor-detail-overview"><span className={`registry-chip registry-chip--${tone(selected.status)}`}>{label(selected.status)}</span><span>Host: <strong>{selected.host}</strong></span><span>Scheduled: <strong>{timestamp(selected.starts)}</strong></span><span>Visitor Type: <strong>{selected.visitorType ?? 'General'}</strong></span></div>
      <section className="visitor-detail-section"><h3>Visitor information</h3><dl className="visitor-detail-grid">
        <div><dt>Visitor email</dt><dd>{selected.email ?? '—'}</dd></div>
        <div><dt>Meeting subject</dt><dd>{selected.meeting?.subject ?? '—'}</dd></div>
        <div><dt>Location</dt><dd>{selected.meeting?.location ?? '—'}</dd></div>
        <div><dt>Agenda</dt><dd>{selected.meeting?.agenda ?? '—'}</dd></div>
      </dl></section>
      <section className="visitor-detail-section"><h3>Visit information</h3><BookingSummary {...selected} /></section>
      {selected.gadgets?.some(item => item.picture) && <section className="visitor-detail-section"><h3>Captured gadget photos</h3><div className="visitor-gadget-photos">{selected.gadgets.filter(item => item.picture).map(item => <figure key={item.serialNumber}><img src={item.picture} alt={'Captured ' + item.name} /><figcaption>{typeof item.personIndex === 'number' ? `Visitor ${item.personIndex + 1} · ` : ''}{item.name} · {item.serialNumber}</figcaption></figure>)}</div></section>}
      <section className="visitor-detail-section"><DeclaredGadgets gadgets={selected.gadgets} /></section>
      <section className="visitor-detail-section"><h3>Identity evidence</h3>
      {Array.from({ length: Number(selected.evidenceCount) }, (_, index) => <section key={index}>
        <h3>{index === 0 ? selected.visitor : selected.companions?.[index - 1]?.fullName ?? `Visitor ${index + 1}`}</h3>
        <div className="identity-full-grid"><IdentityImage visitId={selected.id} person={index} kind="face" />
          <IdentityImage visitId={selected.id} person={index} kind="government-id" /></div>
      </section>)}
      </section>
      {selected.status === 'PENDING_APPROVAL' && branch?.permissions.includes('visit.approve') && <Link to="/approvals">Open visit approvals</Link>}
    </Modal></ConfigProvider>}
  </div>;
}
