import { useState } from 'react';
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import axios from 'axios';
import { api } from '../../lib/api';
import { initialPassword, parseRoster, type RosterRow } from '../../lib/employeeRoster';
import { downloadCsv } from '../../lib/exports';
import { WorkspaceSelect } from '../../ui/Controls';
import { Callout, Field } from '../../ui/components';

type Batch = { key: string; filename: string; rows: (RosterRow & { password: string })[] };

export function BulkEmployeeImport({ branches, onImported }: {
  branches: { value: string; label: string }[]; onImported: () => void;
}) {
  const [selected, setSelected] = useState('');
  const [batch, setBatch] = useState<Batch>();
  const [parsing, setParsing] = useState(false);
  const [issue, setIssue] = useState('');
  const [credentials, setCredentials] = useState<Batch>();
  const branch = branches.find(option => option.value === selected) ?? branches[0];

  const send = useMutation({
    mutationFn: (ready: Batch) => api.post<{ created: number }>('/employees/bulk', { branchId: branch?.value, rows: ready.rows },
      { headers: { 'Idempotency-Key': ready.key } }),
    onSuccess: (_response, ready) => { setCredentials(ready); setBatch(undefined); onImported(); },
    onError: error => setIssue(axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
      ? error.response.data.message : 'The roster could not be imported. Check the entries and try again.'),
  });

  async function openFile(file?: File) {
    if (!file || !branch || parsing || send.isPending) return;
    setIssue('');
    setBatch(undefined);
    setParsing(true);
    try {
      const rows = await parseRoster(file, { id: branch.value, label: branch.label });
      setBatch({ key: crypto.randomUUID(), filename: file.name, rows: rows.map(row => ({ ...row, password: initialPassword() })) });
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'The file could not be read.');
    } finally { setParsing(false); }
  }

  return <div className="form-stack">
    <Field id="bulk-branch" label="Target branch"><WorkspaceSelect id="bulk-branch" value={branch?.value} options={branches}
      disabled={branches.length <= 1 || parsing || send.isPending} onChange={value => {
        setSelected(value); setBatch(undefined); setIssue('');
      }} /></Field>
    <p className="muted"><strong>Default role: Host.</strong> Import up to 50 employees per file.</p>
    <label className="roster-drop file-control" onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault(); if (!credentials) void openFile(event.dataTransfer.files[0]);
    }}>
      <input type="file" accept=".csv,.xlsx" aria-label="Choose employee roster file"
        disabled={!branch || parsing || send.isPending || Boolean(credentials)}
        onChange={event => { void openFile(event.target.files?.[0]); event.target.value = ''; }} />
      <span><UploadOutlined aria-hidden="true" /> {parsing ? 'Reading roster…' : 'Choose or drop a roster file'}</span>
      <small>CSV or XLSX · 1 MB maximum</small>
    </label>
    <button type="button" className="button button--secondary" onClick={() => downloadCsv('employee-template.csv', [
      ['Full name', 'Email', 'Employee ID', 'Department'],
    ])}><DownloadOutlined aria-hidden="true" /> Download CSV template</button>
    {batch && <section className="roster-preview" aria-label="Import preview">
      <strong>{batch.filename} · {batch.rows.length} employees</strong>
      <ul>{batch.rows.slice(0, 4).map(row => <li key={row.email}>{row.fullName} · {row.employeeCode} · {row.department}</li>)}</ul>
      {batch.rows.length > 4 && <small>And {batch.rows.length - 4} more</small>}
    </section>}
    {issue && <Callout tone="error">{issue}</Callout>}
    {batch && <button type="button" className="button button--primary" disabled={send.isPending} onClick={() => {
      setIssue(''); send.mutate(batch);
    }}>{send.isPending ? 'Importing…' : `Import ${batch.rows.length} as Hosts`}</button>}
    {credentials && <>
      <Callout tone="success">{credentials.rows.length} Host accounts created. Welcome emails with a password setup link are being sent in the background; if one does not arrive, share that person's initial password from the download. Download the initial passwords before switching forms.</Callout>
      <button type="button" className="button button--secondary" onClick={() => {
        downloadCsv('initial-employee-passwords.csv', [['Email', 'Initial password'], ...credentials.rows.map(row => [row.email, row.password])]);
        setCredentials(undefined);
        send.reset();
      }}>Download initial passwords</button>
      <p className="muted">This download contains credentials. Share each password privately and delete the file after use.</p>
    </>}
  </div>;
}
