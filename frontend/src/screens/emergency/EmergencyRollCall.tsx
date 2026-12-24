import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { DownloadOutlined, PrinterOutlined, ReloadOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import { downloadCsv } from '../../lib/exports';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { BranchField, WorkspaceSelect } from '../../ui/Controls';
import { Callout, Field, PageHeader, Panel, StatusMessage } from '../../ui/components';
import type { PresentVisitor } from '../../ui/PresenceTable';

type MusterVisitor = Omit<PresentVisitor, 'since'> & { since: string | null; checkedOutAt?: string; accounted?: number; persons: number; company?: string; source?: 'PRE_REG' | 'WALK_IN' };
const people = (rows: MusterVisitor[]) => rows.reduce((count, row) => count + row.persons, 0);
const entryTime = (since?: string | null) => since ? new Date(since).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : '—';

export function EmergencyRollCall() {
  const access = useWorkspace();
  const branches = eligibleBranches(access.data?.branches, 'presence.read');
  const [selected, setSelected] = useState('');
  const [division, setDivision] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const branch = branches.find(item => item.id === selected) ?? branches[0];
  const canMark = branch?.permissions.includes('branch.emergency.set');
  const base = `/checkin/emergency/${branch?.id}/presence`;
  const presence = useQuery({
    queryKey: ['rollcall', branch?.id],
    enabled: Boolean(branch),
    queryFn: () => api.get<MusterVisitor[]>(base).then(({ data }) => data),
    refetchInterval: 10_000,
  });
  const departures = useQuery({
    queryKey: ['rollcall-departures', branch?.id],
    enabled: Boolean(branch),
    queryFn: () => api.get<MusterVisitor[]>(`/checkin/emergency/${branch?.id}/departures`).then(({ data }) => data),
    refetchInterval: 10_000,
  });
  const mark = useMutation({
    mutationFn: ({ id, accounted }: { id: string; accounted: boolean }) => api.post(`${base}/${id}/accounted`, { accounted }),
    onSuccess: () => presence.refetch(),
    meta: { successToast: 'Roll-call updated.', errorToast: 'Could not update roll-call. Refresh the current list.' },
  });
  const rows = presence.data ?? [];
  const checklist = [...rows, ...(departures.data ?? [])];
  const accounted = rows.filter(row => row.accounted);
  const groups = rows.filter(row => row.persons > 1);
  const divisions = [...new Set(checklist.flatMap(row => row.division ? [row.division] : []))].sort();
  const filtered = checklist.filter(row => (!division || row.division === division) &&
    (filter === 'all' || (filter === 'departed' ? Boolean(row.checkedOutAt) : !row.checkedOutAt && Boolean(row.accounted) === (filter === 'accounted'))) &&
    [row.visitor_name, row.host_name, row.badge_no, row.company, row.source === 'WALK_IN' ? 'walk-in' : 'pre-registered', row.persons > 1 ? 'group' : 'individual']
      .some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  const total = people(rows);
  const confirmed = people(accounted);
  const percentage = total ? Math.round(confirmed * 100 / total) : 0;

  return <>
    <PageHeader title={`Current presence — ${branch?.name ?? 'Branch'}`} description="Track people on site and confirm they have reached the assembly point." />
    <div className="form-stack muster">
      <div className="muster-banner">
        <Callout tone="warning">Mark a group accounted for only after confirming everyone in that booking is present.</Callout>
        <div className="button-group">
          <button type="button" className="button button--secondary" disabled={!checklist.length} onClick={() => window.print()}><PrinterOutlined /> Print muster sheet</button>
          <button type="button" className="button button--secondary" disabled={!checklist.length} onClick={() => downloadCsv('muster-sheet.csv', [
            ['Visitor', 'Registration type', 'Company', 'Host', 'Division/Department', 'Badge', 'Checked in at (ISO)', 'Checked out at (ISO)', 'People', 'Roll-call status'],
            ...checklist.map(row => [row.visitor_name, row.source === 'WALK_IN' ? 'Walk-In' : 'Pre-registered', row.company, row.host_name, row.division, row.badge_no, row.since, row.checkedOutAt, row.persons, row.checkedOutAt ? 'Checked out' : row.accounted ? 'Accounted' : 'Unaccounted']),
          ])}><DownloadOutlined /> Export CSV</button>
        </div>
      </div>
      <div className="ops-metrics">
        {[['Total inside', total], ['Accounted for', confirmed], ['Unaccounted', total - confirmed], ['People in groups', people(groups)]].map(([label, value]) =>
          <div className="kpi" key={label}><dl><dt>{label}</dt><dd>{presence.data ? value : '—'}</dd></dl>
            {label === 'Accounted for' && <>
              <small>{confirmed} of {total} accounted for · {percentage}%</small>
              <div className="muster-progress" role="progressbar" aria-label="Roll-call progress"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage}>
                <span style={{ width: `${percentage}%` }} />
              </div>
            </>}
            {label === 'People in groups' && <small>{groups.length} group bookings</small>}
          </div>)}
      </div>
      <div className="report-filters ops-filters">
        <BranchField id="rollcall-branch" branches={branches} value={branch?.id ?? ''} onChange={id => { setSelected(id); setDivision(''); }} />
        <Field id="rollcall-search" label="Search muster checklist"><input id="rollcall-search" type="search" placeholder="Visitor, host, badge or group"
          value={search} onChange={event => setSearch(event.target.value)} /></Field>
        <Field id="rollcall-division" label="Filter by Division/Department"><WorkspaceSelect id="rollcall-division" value={division || 'all'}
          options={[{ value: 'all', label: 'All divisions/departments' }, ...divisions.map(value => ({ value, label: value }))]}
          onChange={value => setDivision(value === 'all' ? '' : value)} /></Field>
        <Field id="rollcall-status" label="Filter by roll-call status"><WorkspaceSelect id="rollcall-status" value={filter}
          options={[{ value: 'all', label: 'All bookings' }, { value: 'unaccounted', label: 'Unaccounted' }, { value: 'accounted', label: 'Accounted' }, { value: 'departed', label: 'Checked out today' }]} onChange={setFilter} /></Field>
      </div>
      <Panel title="Roll-call muster checklist" icon={<SafetyCertificateOutlined />}
        subtitle={presence.dataUpdatedAt ? `Last synced at ${entryTime(new Date(presence.dataUpdatedAt).toISOString())} IST · Includes up to 50 departures today` : 'Refreshes every 10 seconds'}
        actions={<button type="button" className="button button--secondary button--small" disabled={!branch || presence.isFetching || departures.isFetching}
          onClick={() => void Promise.all([presence.refetch(), departures.refetch()])}><ReloadOutlined /> Refresh</button>}>
        {presence.isLoading && <StatusMessage kind="loading">Loading current presence…</StatusMessage>}
        {presence.isError && <StatusMessage kind="error">Could not refresh presence. Any rows shown are from the last successful refresh.</StatusMessage>}
        {departures.isError && <StatusMessage kind="error">Could not refresh today’s departures.</StatusMessage>}
        {presence.data && !filtered.length && <StatusMessage>No bookings match the current filters.</StatusMessage>}
        {filtered.length > 0 && <div className="ops-table-wrap"><table className="ops-table muster-table">
          <thead><tr><th scope="col">Roll-call status</th><th scope="col">Visitor and company</th><th scope="col">Registration type</th><th scope="col">Host</th><th scope="col">Division/Department</th><th scope="col">Badge</th><th scope="col">Checked in (IST)</th><th scope="col">Checked out (IST)</th></tr></thead>
          <tbody>{filtered.map(row => <tr key={row.visit_id} className={row.accounted ? 'muster-accounted' : ''}>
            <td>{row.checkedOutAt ? <span className="ops-pill muster-departed">Checked out</span> : canMark ? <label className={`ops-pill ops-pill--${row.accounted ? 'success' : 'danger'}`}>
              <input type="checkbox" checked={Boolean(row.accounted)} disabled={mark.isPending || presence.isError}
                aria-label={`Accounted for ${row.visitor_name}`} onChange={event => mark.mutate({ id: row.visit_id, accounted: event.target.checked })} />
              {row.accounted ? 'Accounted' : 'Unaccounted'}</label> : <span>{row.accounted ? 'Accounted' : 'Unaccounted'}</span>}</td>
            <th scope="row">{row.visitor_name}<small>{row.persons > 1 ? `Group of ${row.persons}` : 'Individual'}{row.company && ` · ${row.company}`}</small></th>
            <td><span className={`ops-pill ${row.source === 'WALK_IN' ? 'ops-pill--warning' : 'ops-pill--neutral'}`}>{row.source === 'WALK_IN' ? 'Walk-In' : 'Pre-registered'}</span></td>
            <td>{row.host_name}</td><td>{row.division ?? '—'}</td><td>{row.badge_no}</td><td>{entryTime(row.since)}</td><td>{entryTime(row.checkedOutAt)}</td>
          </tr>)}</tbody>
        </table></div>}
      </Panel>
    </div>
  </>;
}
