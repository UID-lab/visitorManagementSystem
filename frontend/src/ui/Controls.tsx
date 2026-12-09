import { ConfigProvider, DatePicker, Select } from 'antd';
import dayjs from 'dayjs';
import type { BranchOption } from '../lib/workspace';
import { Field } from './components';

const theme = {
  token: { colorPrimary: '#176b63', colorText: '#13283b', borderRadius: 10, controlHeight: 44, fontFamily: 'inherit' },
};

type Option = { label: string; value: string };

export function WorkspaceSelect({ id, options, value, onChange, invalid, disabled }: {
  id: string; options: Option[]; value?: string; onChange: (value: string) => void; invalid?: boolean; disabled?: boolean;
}) {
  return <ConfigProvider theme={theme}><Select
    id={id} className="workspace-control" options={options} value={value || undefined}
    onChange={onChange} status={invalid ? 'error' : undefined} disabled={disabled} placeholder="Choose an option"
    aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : undefined}
    getPopupContainer={trigger => trigger.parentElement ?? document.body}
  /></ConfigProvider>;
}

export function CalendarField({ id, value, onChange, invalid }: {
  id: string; value?: string; onChange: (value: string) => void; invalid?: boolean;
}) {
  return <ConfigProvider theme={theme}><DatePicker
    id={id} className="workspace-control" format="DD MMM YYYY" placeholder="Choose a date"
    value={value ? dayjs(value) : null} onChange={selected => onChange(selected?.format('YYYY-MM-DD') ?? '')}
    status={invalid ? 'error' : undefined} aria-invalid={invalid || undefined}
    aria-describedby={invalid ? `${id}-error` : undefined}
    getPopupContainer={trigger => trigger.parentElement ?? document.body}
  /></ConfigProvider>;
}

export function BranchField({ id, branches, value, onChange }: {
  id: string; branches: BranchOption[]; value: string; onChange: (value: string) => void;
}) {
  if (branches.length <= 1) return null;
  return <Field id={id} label="Branch"><WorkspaceSelect id={id} value={value} onChange={onChange}
    options={branches.map(branch => ({ value: branch.id, label: branch.name }))} /></Field>;
}

export const purposes = [
  { value: 'MEETING', label: 'Meeting' }, { value: 'INTERVIEW', label: 'Interview' },
  { value: 'VENDOR_DELIVERY', label: 'Vendor delivery' }, { value: 'AUDIT', label: 'Audit' },
  { value: 'MAINTENANCE', label: 'Maintenance' }, { value: 'OTHER', label: 'Other' },
];
