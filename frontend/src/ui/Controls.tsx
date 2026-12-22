import type { ReactNode } from 'react';
import { CalendarOutlined, ClockCircleOutlined, DownOutlined } from '@ant-design/icons';
import { ConfigProvider, DatePicker, Select, TimePicker } from 'antd';
import dayjs from 'dayjs';
import type { BranchOption } from '../lib/workspace';
import { useTheme } from './Theme';
import { Field } from './components';

const theme = {
  token: {
    colorPrimary: '#176b63', colorText: '#13283b', colorTextPlaceholder: '#52697d',
    colorBorder: '#a9bfcd', borderRadius: 12, controlHeight: 50,
    fontFamily: 'Manrope, system-ui, sans-serif', fontSize: 14, motionDurationFast: '0.14s',
  },
  components: {
    Select: { optionHeight: 43, optionPadding: '10px 13px', optionActiveBg: '#edf6f5',
      optionSelectedBg: '#dbf1ed', optionSelectedColor: '#124f49', optionSelectedFontWeight: 750 },
    DatePicker: { cellHoverBg: '#edf6f5', cellActiveWithRangeBg: '#dbf1ed', timeColumnHeight: 220, timeCellHeight: 38 },
  },
};
const darkTheme: typeof theme = {
  token: { ...theme.token, colorPrimary: '#70d8cb', colorText: '#e7eef9', colorTextPlaceholder: '#afbed2', colorBorder: '#526783' },
  components: {
    Select: { ...theme.components.Select, optionActiveBg: '#23374d', optionSelectedBg: '#204946', optionSelectedColor: '#b9fff1' },
    DatePicker: { ...theme.components.DatePicker, cellHoverBg: '#2b405a', cellActiveWithRangeBg: '#204946' },
  },
};
const timeFormat = 'HH:mm';
const popupHost = (trigger: HTMLElement) => trigger.closest<HTMLElement>('.field') ?? document.body;


type Option = { label: string; value: string };

export function WorkspaceSelect({ id, options, value, onChange, invalid, disabled, searchable, renderLabel }: {
  id: string; options: Option[]; value?: string; onChange: (value: string) => void; invalid?: boolean; disabled?: boolean; searchable?: boolean; renderLabel?: (option: Option) => ReactNode;
}) {
  const { dark } = useTheme();
  return <ConfigProvider theme={dark ? darkTheme : theme}><Select<string, Option>
    id={id} getPopupContainer={popupHost} className="workspace-control vms-select" popupClassName="vms-options" virtual={Boolean(searchable)} showSearch={searchable} optionFilterProp="label" options={options} value={value || undefined}
    optionRender={renderLabel ? option => renderLabel(option.data) : undefined}
    labelRender={renderLabel ? option => renderLabel({ value: String(option.value), label: String(option.label ?? option.value) }) : undefined}
    onChange={onChange} status={invalid ? 'error' : undefined} disabled={disabled} placeholder="Choose an option"
    suffixIcon={<DownOutlined className="vms-control-icon" aria-hidden="true" />}
    aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : undefined}
  /></ConfigProvider>;
}

export function CalendarField({ id, value, onChange, invalid, minDate }: {
  id: string; value?: string; onChange: (value: string) => void; invalid?: boolean; minDate?: string;
}) {
  const { dark } = useTheme();
  return <ConfigProvider theme={dark ? darkTheme : theme}><DatePicker
    id={id} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
    getPopupContainer={popupHost} className="workspace-control vms-picker"
    disabledDate={minDate ? candidate => candidate.isBefore(dayjs(minDate), 'day') : undefined} popupClassName="vms-picker-menu" format="DD MMM YYYY" placeholder="Choose a date"
    suffixIcon={<CalendarOutlined className="vms-control-icon" aria-hidden="true" />}
    value={value ? dayjs(value) : null} onChange={selected => onChange(selected?.format('YYYY-MM-DD') ?? '')}
    status={invalid ? 'error' : undefined} aria-invalid={invalid || undefined}
    aria-describedby={invalid ? `${id}-error` : undefined}
  /></ConfigProvider>;
}

export function TimeField({ id, value, onChange, invalid, minTime }: {
  id: string; value?: string; onChange: (value: string) => void; invalid?: boolean; minTime?: string;
}) {
  const { dark } = useTheme();
  const [hour, minute] = minTime?.split(':').map(Number) ?? [];
  const before = (number: number) => Array.from({ length: number }, (_, i) => i);
  return <ConfigProvider theme={dark ? darkTheme : theme}><TimePicker
    disabledTime={minTime ? () => ({
      disabledHours: () => before(hour),
      disabledMinutes: value => value === hour ? before(minute) : [],
    }) : undefined}
    id={id} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
    getPopupContainer={popupHost} className="workspace-control vms-picker vms-time" popupClassName="vms-picker-menu vms-time-menu"
    format={timeFormat} placeholder="HH:MM" showNow={false}
    value={value ? dayjs(`2000-01-01T${value}`) : null}
    onChange={selected => onChange(selected?.format(timeFormat) ?? '')}
    aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : undefined}
    status={invalid ? 'error' : undefined}
    suffixIcon={<ClockCircleOutlined className="vms-control-icon" aria-hidden="true" />}
    renderExtraFooter={() => <span className="vms-time-hint">24-hour time</span>}
  /></ConfigProvider>;
}

export function BranchField({ id, branches, value, onChange }: {
  id: string; branches: BranchOption[]; value: string; onChange: (value: string) => void;
}) {
  if (branches.length <= 1) return null;
  return <Field id={id} label="Branch"><WorkspaceSelect id={id} value={value} onChange={onChange}
    options={branches.map(branch => ({ value: branch.id, label: branch.name }))} /></Field>;
}

export const visitorTypes = [
  { value: 'Pilot', label: 'Pilot' }, { value: 'Contractor', label: 'Contractor' },
  { value: 'Family', label: 'Family' }, { value: 'Auditor', label: 'Auditor' },
  { value: 'Govt Delegate', label: 'Govt Delegate' }, { value: 'General', label: 'General' },
];

export const purposes = [
  { value: 'MEETING', label: 'Meeting' }, { value: 'INTERVIEW', label: 'Interview' },
  { value: 'VENDOR_DELIVERY', label: 'Vendor delivery' }, { value: 'AUDIT', label: 'Audit' },
  { value: 'MAINTENANCE', label: 'Maintenance' }, { value: 'OTHER', label: 'Other' },
];
