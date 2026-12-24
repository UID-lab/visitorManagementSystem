import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DownloadOutlined, HistoryOutlined } from '@ant-design/icons';
import { Modal } from 'antd';
import { api } from '../../lib/api';
import { downloadCsv, todayInIndia } from '../../lib/exports';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { BranchField, CalendarField, WorkspaceSelect } from '../../ui/Controls';
import { DeclaredGadgets, type Gadget } from '../../ui/EntryDetails';
import { Field, PageHeader, Panel, StatusMessage } from '../../ui/components';

type Decision = {
  id: string; visitId: string; status: 'APPROVED' | 'REJECTED'; decidedAt: string;
  visitor: string; host: string; company: string | null; reviewer: string | null; division: string | null;
  persons: number; vehicleNo: string | null; gadgets: Gadget[]; comment: string | null;
};
type HistoryPage = { total: number; approved: number; rejected: number; pageSize: number; rows: Decision[] };
const formatTime = (value: string) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
const statusLabel = (status: Decision['status']) => status === 'APPROVED' ? 'Approved' : 'Rejected';
export const visibleDecisionComment = (comment: string | null) => comment?.split(/\r?\n/)
  .filter(line => !/visit reference\s+[0-9a-f]{8}-[0-9a-f-]{27}/i.test(line))
  .join('\n').trim() || '';

export function ApprovalHistory() {
  const { data } = useWorkspace();
  const branches = eligibleBranches(data?.branches, 'visit.approve');
  const [selected, setSelected] = useState('');
  const branch = branches.find(item => item.id === selected) ?? branches[0];
  const [filters, setFilters] = useState({ from: todayInIndia(-7), to: todayInIndia(), search: '', status: 'ALL' });
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<Decision | null>(null);
  const change = (key: keyof typeof filters, value: string) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  const valid = Boolean(branch && filters.from && filters.to && filters.from <= filters.to);
  const history = useQuery({
    queryKey: ['approval-history', branch?.id, filters, page],
    enabled: valid,
    queryFn: () => api.get<HistoryPage>('/approvals/history', { params: {
      ...filters, branchId: branch?.id, status: filters.status === 'ALL' ? undefined : filters.status, page,
    } }).then(({ data }) => data),
  });
  const result = history.data;
  const count = result ? (filters.status === 'APPROVED' ? result.approved : filters.status === 'REJECTED' ? result.rejected : result.total) : 0;
  const rows = result?.rows ?? [];

  return <>
    <PageHeader title="Visit approvals history" description="Review recorded decisions and equipment declarations. Dates use India Standard Time." />
    <div className="ops-metrics">
      {[['Total decisions', result?.total], ['Approved', result?.approved], ['Rejected', result?.rejected]].map(([label, total]) =>
        <div className="kpi" key={label}><dl><dt>{label}</dt><dd>{total ?? '—'}</dd></dl></div>)}
    </div>
    <div className="report-filters ops-filters">
      <BranchField id="history-branch" branches={branches} value={branch?.id ?? ''} onChange={id => { setSelected(id); setPage(1); }} />
      <Field id="history-search" label="Search decisions"><input id="history-search" type="search" maxLength={120} placeholder="Visitor, host or company" value={filters.search} onChange={event => change('search', event.target.value)} /></Field>
      <Field id="history-from" label="From date"><CalendarField id="history-from" value={filters.from} onChange={value => change('from', value)} /></Field>
      <Field id="history-to" label="To date"><CalendarField id="history-to" value={filters.to} onChange={value => change('to', value)} /></Field>
      <Field id="history-status" label="Decision"><WorkspaceSelect id="history-status" value={filters.status} onChange={value => change('status', value)}
        options={[{ value: 'ALL', label: 'All statuses' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' }]} /></Field>
    </div>
    <Panel title="Decision log" icon={<HistoryOutlined />} actions={<button type="button" className="button button--secondary" disabled={!rows.length}
      onClick={() => downloadCsv('approval-decisions.csv', [
        ['Visitor', 'Company', 'Host', 'Decision', 'Decided at (IST)', 'Reviewer', 'Vehicle No'],
        ...rows.map(row => [row.visitor, row.company, row.host, row.status, formatTime(row.decidedAt), row.reviewer, row.vehicleNo]),
      ])}><DownloadOutlined /> Export page CSV</button>}>
      {!valid && <StatusMessage kind="error">Choose a valid date range.</StatusMessage>}
      {valid && history.isLoading && <StatusMessage kind="loading">Loading decisions…</StatusMessage>}
      {history.isError && <StatusMessage kind="error">Could not load decisions. Choose a range of up to 93 days and try again.</StatusMessage>}
      {result && !rows.length && <StatusMessage>No decisions match these filters.</StatusMessage>}
      {rows.length > 0 && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th scope="col">Visitor and company</th><th scope="col">Host and Division/Department</th><th scope="col">Decision</th><th scope="col">Decided at</th><th scope="col">Equipment and vehicle</th><th scope="col">Details</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <th scope="row">{row.visitor}<small>{row.company ?? 'Company unspecified'} · {row.persons > 1 ? `Group of ${row.persons}` : 'Individual'}</small></th>
          <td>{row.host}<small>{row.division ?? 'Division/Department unspecified'}</small></td>
          <td><span className={`ops-pill ops-pill--${row.status === 'APPROVED' ? 'success' : 'danger'}`}>{statusLabel(row.status)}</span></td>
          <td>{formatTime(row.decidedAt)}<small>{row.reviewer ?? 'Reviewer unavailable'}</small></td>
          <td>{row.vehicleNo || '—'}<small>{row.gadgets.length} declared</small></td>
          <td><button className="button button--secondary button--small" onClick={() => setDetail(row)}>View decision</button></td>
        </tr>)}</tbody>
      </table></div>}
      {result && <div className="ops-pagination">
        <span>{rows.length ? `Showing ${(page - 1) * result.pageSize + 1}–${(page - 1) * result.pageSize + rows.length} of ${count}` : `${count} decisions`}</span>
        <div className="button-group"><button className="button button--secondary button--small" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <button className="button button--secondary button--small" disabled={page * result.pageSize >= count} onClick={() => setPage(page + 1)}>Next</button></div>
      </div>}
    </Panel>
    {detail && <Modal open title={detail.visitor} footer={null} onCancel={() => setDetail(null)}>
      <p>{statusLabel(detail.status)} · {formatTime(detail.decidedAt)}{detail.reviewer && ` · ${detail.reviewer}`}</p>
      {visibleDecisionComment(detail.comment) && <p>{visibleDecisionComment(detail.comment)}</p>}
      <DeclaredGadgets gadgets={detail.gadgets} />
    </Modal>}
  </>;
}
