import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CopyOutlined, DeleteOutlined, EditOutlined, PlusOutlined, TeamOutlined, UserAddOutlined } from '@ant-design/icons';
import { Modal } from 'antd';
import axios from 'axios';
import { initialPassword } from '../../lib/employeeRoster';
import { BulkEmployeeImport } from './BulkEmployeeImport';
import { api } from '../../lib/api';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { Callout, Field, PageHeader, Panel, StatusMessage } from '../../ui/components';
import { WorkspaceSelect } from '../../ui/Controls';
import { toast } from '../../ui/Toast';

const roles = [
  { value: 'HOST', label: 'Host' }, { value: 'APPROVER', label: 'Approver' },
  { value: 'SECURITY', label: 'Security' }, { value: 'RECEPTION', label: 'Reception' },
  { value: 'BRANCH_ADMIN', label: 'Branch Admin' }, { value: 'SUPER_ADMIN', label: 'Super Admin' },
];

type Draft = { fullName: string; email: string; employeeCode: string; department: string; branchId: string; role: string };
type Employee = Omit<Draft, 'branchId' | 'department' | 'employeeCode' | 'role'> & {
  id: string; active: boolean; editable: boolean; branchId: string | null; branchName: string | null;
  department: string | null; employeeCode: string | null; role: string | null;
};
type Directory = { page: number; pageSize: number; total: number; rows: Employee[] };
const defaultFilters = { branchId: '', role: '', status: 'active', search: '' };
const emptyDraft: Draft = { fullName: '', email: '', employeeCode: '', department: '', branchId: '', role: 'HOST' };
const label = (role: string | null) => roles.find(option => option.value === role)?.label ?? role ?? 'Unassigned';

export function Employees() {
  const { data } = useWorkspace();
  const branches = eligibleBranches(data?.branches, 'employee.manage');
  const superAdmin = data?.isSuperAdmin ?? false;
  const [draft, setDraft] = useState(emptyDraft);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [editId, setEditId] = useState('');
  const [remove, setRemove] = useState<Employee | null>(null);
  const [credential, setCredential] = useState<{ email: string; password: string; welcomeEmailSent: boolean } | null>(null);
  const [formError, setFormError] = useState('');
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const client = useQueryClient();
  const params = { ...filters, search: filters.search.trim(), page };
  const directory = useQuery({
    queryKey: ['employees', params],
    enabled: Boolean(data),
    queryFn: () => api.get<Directory>('/employees', { params }).then(response => response.data),
  });
  const [resetTarget, setResetTarget] = useState<{ id: string; name: string }>();
  const [showResetQueue, setShowResetQueue] = useState(false);
  const resets = useQuery({
    queryKey: ['employee-password-resets'], enabled: Boolean(data), refetchInterval: 15_000,
    queryFn: () => api.get<{ userId: string; fullName: string; email: string; requestedAt: string }[]>('/employees/password-resets').then(response => response.data),
  });
  const reset = useMutation({
    mutationFn: (id: string) => api.post(`/employees/${id}/password-reset`),
    onSuccess: () => { setResetTarget(undefined); void resets.refetch(); toast('The reset link was sent.', 'success'); },
    onError: error => toast(axios.isAxiosError(error) ? error.response?.data?.message ?? 'Could not send the reset link.' : 'Could not send the reset link.', 'error'),
  });
  const branchId = draft.branchId || branches[0]?.id || '';
  const updates = () => {
    void client.invalidateQueries({ queryKey: ['employees'] });
    void client.invalidateQueries({ queryKey: ['workspace-access'] });
  };
  const save = useMutation({
    mutationFn: async ({ values, id }: { values: Draft; id: string }) => {
      if (id) {
        await api.patch(`/employees/${id}`, values);
        return null;
      }
      const password = initialPassword();
      const { data } = await api.post<{ welcomeEmailSent: boolean }>('/employees', { ...values, password });
      return { email: values.email, password, welcomeEmailSent: data.welcomeEmailSent };
    },
    onSuccess: (newCredential) => {
      save.reset();
      setDraft(emptyDraft);
      setEditId('');
      setFormError('');
      setCredential(newCredential);
      if (newCredential) setFilters({ ...defaultFilters, search: newCredential.email });
      setPage(1);
      updates();
      toast(newCredential ? 'Employee account created.' : 'Employee updated.', 'success');
    },
    onError: error => setFormError(axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
      ? error.response.data.message : 'Could not save the employee. Check the details and try again.'),
  });
  const deactivate = useMutation({
    mutationFn: (id: string) => api.delete(`/employees/${id}`),
    onSuccess: () => {
      if (remove?.id === editId) { setEditId(''); setDraft(emptyDraft); setFormError(''); }
      setRemove(null);
      setPage(1);
      updates();
      toast('Employee deactivated.', 'success');
    },
    meta: { errorToast: 'Could not deactivate the employee.' },
  });
  const result = directory.data;
  const pages = Math.max(1, Math.ceil((result?.total ?? 0) / (result?.pageSize ?? 6)));
  const startPage = Math.max(1, Math.min(page - 2, pages - 4));
  const pageNumbers = Array.from({ length: Math.min(pages, 5) }, (_, index) => startPage + index);
  const branchOptions = branches.map(branch => ({ value: branch.id, label: branch.name }));
  const roleOptions = superAdmin ? roles : roles.slice(0, 4);
  const filter = (name: keyof typeof filters, value: string) => { setFilters(current => ({ ...current, [name]: value })); setPage(1); };
  const update = (name: keyof Draft, value: string) => setDraft(current => ({ ...current, [name]: value }));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');
    setCredential(null);
    save.mutate({ id: editId, values: { ...draft, branchId, email: draft.email.trim().toLowerCase() } });
  }

  return <>
    <PageHeader title={superAdmin ? 'Employee & admin management' : 'Employee management'}
      description={superAdmin ? 'Manage staff and administrator accounts across the tenant.' :
        'Manage employee accounts in the branches you administer.'} />
    <div className="employee-layout">
      <Panel title={editId ? 'Edit employee' : 'Add employee'} icon={<UserAddOutlined />}
        subtitle="Manage staff details, departments and workspace access.">
        <div className="employee-mode booking-segments" role="group" aria-label="Employee entry mode">
          <button type="button" aria-pressed={mode === 'single'} onClick={() => setMode('single')}>Single employee</button>
          <button type="button" aria-pressed={mode === 'bulk'} onClick={() => setMode('bulk')}>Bulk import</button>
        </div>
        {mode === 'bulk' ? <BulkEmployeeImport branches={branchOptions} onImported={() => { setFilters(defaultFilters); setPage(1); updates(); }} /> :
        <form className="form-stack" onSubmit={submit} aria-busy={save.isPending}>
          <Field id="employee-name" label="Full name"><input id="employee-name" required minLength={2} maxLength={120}
            value={draft.fullName} onChange={event => update('fullName', event.target.value)} /></Field>
          <Field id="employee-email" label="Email address"><input id="employee-email" required type="email" maxLength={255}
            value={draft.email} onChange={event => update('email', event.target.value)} /></Field>
          <Field id="employee-code" label="Employee ID"><input id="employee-code" required maxLength={32}
            pattern="[A-Za-z0-9][A-Za-z0-9\\-]*" placeholder="EMP-4082" value={draft.employeeCode}
            onChange={event => update('employeeCode', event.target.value)} /></Field>
          <Field id="employee-branch" label="Branch"><WorkspaceSelect id="employee-branch" value={branchId}
            disabled={branches.length <= 1 || Boolean(editId && !superAdmin)} options={branchOptions} onChange={value => update('branchId', value)} /></Field>
          <Field id="employee-role" label="System role"><WorkspaceSelect id="employee-role" value={draft.role}
            options={roleOptions} onChange={value => update('role', value)} /></Field>
          <Field id="employee-department" label="Department"><input id="employee-department" required maxLength={120}
            placeholder="e.g. Aerostructures" value={draft.department} onChange={event => update('department', event.target.value)} /></Field>
          {formError && <Callout tone="error">{formError}</Callout>}
          <div className="button-group">
            <button className="button button--primary" disabled={save.isPending || !branchId}><PlusOutlined aria-hidden="true" /> {editId ? 'Save changes' : 'Add employee'}</button>
            <button type="button" className="button button--secondary" onClick={() => { setEditId(''); setDraft(emptyDraft); setFormError(''); }}>Clear</button>
          </div>
        </form>}
      </Panel>
      <Panel title="Employee directory" icon={<TeamOutlined />} actions={result && <span className="status-pill">{result.total} total</span>}>
        <div className="reset-queue">
          <button type="button" className="button button--secondary button--small" aria-expanded={showResetQueue}
            onClick={() => setShowResetQueue(value => !value)}>Reset requests ({resets.data?.length ?? 0})</button>
          {showResetQueue && (resets.isError ? <p role="alert">Could not load reset requests.</p> :
            resets.data?.length ? <ul>{resets.data.map(item => <li key={item.userId}>
              <div><strong>{item.fullName}</strong><small>{item.email}</small></div>
              <button type="button" className="button button--primary button--small"
                onClick={() => setResetTarget({ id: item.userId, name: item.fullName })}>Approve reset</button>
            </li>)}</ul> : <p>No reset requests are waiting.</p>)}
        </div>
        <div className="report-filters employee-filters">
          <Field id="employee-search" label="Search employees"><input id="employee-search" type="search" maxLength={120} placeholder="Name, email or employee ID"
            value={filters.search} onChange={event => filter('search', event.target.value)} /></Field>
          {branchOptions.length > 1 && <Field id="employee-branch-filter" label="Filter by branch"><WorkspaceSelect id="employee-branch-filter"
            value={filters.branchId || 'all'} options={[{ value: 'all', label: 'All branches' }, ...branchOptions]}
            onChange={value => filter('branchId', value === 'all' ? '' : value)} /></Field>}
          <Field id="employee-role-filter" label="Filter by role"><WorkspaceSelect id="employee-role-filter" value={filters.role || 'all'}
            options={[{ value: 'all', label: 'All roles' }, ...roles]} onChange={value => filter('role', value === 'all' ? '' : value)} /></Field>
          <Field id="employee-status" label="Status"><WorkspaceSelect id="employee-status" value={filters.status}
            options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All statuses' }]}
            onChange={value => filter('status', value)} /></Field>
        </div>
        {directory.isLoading && <StatusMessage kind="loading">Loading employees…</StatusMessage>}
        {directory.isError && <StatusMessage kind="error">Could not load the employee directory.</StatusMessage>}
        {result?.rows.length === 0 && <StatusMessage>No employees match these filters.</StatusMessage>}
        {Boolean(result?.rows.length) && <div className="ops-table-wrap" tabIndex={0} aria-label="Employee directory results">
          <table className="ops-table employee-table">
            <thead><tr><th scope="col">Employee and email</th><th scope="col">Employee ID</th><th scope="col">Branch</th>
              <th scope="col">Role and status</th><th scope="col">Department</th><th scope="col">Actions</th></tr></thead>
            <tbody>{result?.rows.map(employee => <tr key={`${employee.id}:${employee.branchId}:${employee.role}`}>
              <th scope="row">{employee.fullName}<small>{employee.email}</small></th>
              <td>{employee.employeeCode ?? '—'}</td><td>{employee.branchName ?? 'Tenant-wide'}</td>
              <td><span className={`ops-pill ${employee.active ? 'ops-pill--success' : 'ops-pill--danger'}`}>{label(employee.role)}</span>
                <small>{employee.active ? 'Active' : 'Inactive'}</small></td><td>{employee.department ?? '—'}</td>
              <td>{employee.editable ? <div className="employee-actions">
                {employee.id !== 'user-super' && <button type="button" className="button button--secondary button--small"
                  onClick={() => setResetTarget({ id: employee.id, name: employee.fullName })}>
                  {resets.data?.some(item => item.userId === employee.id) ? 'Approve reset' : 'Reset password'}
                </button>}
                <button type="button" className="button button--secondary button--small" aria-label={`Edit ${employee.fullName}`}
                  onClick={() => {
                    setMode('single');
                    setEditId(employee.id);
                    setDraft({ fullName: employee.fullName, email: employee.email, role: employee.role ?? 'HOST',
                      branchId: employee.branchId ?? '', department: employee.department ?? '', employeeCode: employee.employeeCode ?? '' });
                    setFormError('');
                    document.getElementById('employee-name')?.focus();
                  }}><EditOutlined aria-hidden="true" /> Edit</button>
                <button type="button" className="button button--secondary button--small" aria-label={`Delete ${employee.fullName}`}
                  onClick={() => { deactivate.reset(); setRemove(employee); }}><DeleteOutlined aria-hidden="true" /> Delete</button>
              </div> : <span className="muted">—</span>}</td>
            </tr>)}</tbody>
          </table>
        </div>}
        {result && <nav className="ops-pagination" aria-label="Employee pages">
          <span>{result.rows.length ? `Showing ${(page - 1) * result.pageSize + 1}–${(page - 1) * result.pageSize + result.rows.length} of ${result.total}` : `${result.total} employees`}</span>
          <div className="button-group">
            <button type="button" className="button button--secondary button--small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            {pageNumbers.map(number => <button type="button" key={number} className={`button button--small ${page === number ? 'button--primary' : 'button--secondary'}`}
              aria-current={page === number ? 'page' : undefined} aria-label={`Page ${number}`} onClick={() => setPage(number)}>{number}</button>)}
            <button type="button" className="button button--secondary button--small" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </nav>}
      </Panel>
    </div>
    {resetTarget && <Modal open title={`Reset password for ${resetTarget.name}?`} okText="Send reset link"
      confirmLoading={reset.isPending} onOk={() => reset.mutate(resetTarget.id)} onCancel={() => setResetTarget(undefined)}>
      <p>This sends a one-time link to the employee and ends their existing sessions.</p>
    </Modal>}
    {remove && <Modal open title="Deactivate employee?" okText="Deactivate" okButtonProps={{ danger: true }}
      confirmLoading={deactivate.isPending} onOk={() => deactivate.mutate(remove.id)} onCancel={() => setRemove(null)}>
      <p>{remove.fullName} will lose access immediately. Existing visits and approval records are kept.</p>
      {deactivate.isError && <Callout tone="error">Could not deactivate this account.</Callout>}
    </Modal>}
    {credential && <Modal open title="Share the initial password securely" okText="Done" cancelButtonProps={{ hidden: true }} maskClosable={false}
      onOk={() => setCredential(null)} onCancel={() => setCredential(null)}>
      <p>{credential.welcomeEmailSent ? `The mail server accepted the welcome email for ${credential.email}.` : `The account for ${credential.email} was created, but the welcome email could not be sent. Share the initial password through an approved channel.`}</p>
      <div className="employee-secret"><code>{credential.password}</code>
        <button type="button" className="button button--secondary button--small" onClick={() => {
          void navigator.clipboard.writeText(credential.password).then(() => toast('Password copied.', 'success'),
            () => toast('Copy the password from this dialog.', 'status'));
        }}><CopyOutlined aria-hidden="true" /> Copy</button></div>
    </Modal>}
  </>;
}
