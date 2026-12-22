import type { Dispatch, SetStateAction } from 'react';
import { IdcardOutlined } from '@ant-design/icons';
import { Field, Panel } from './components';

export type Gadget = { clientId?: number; personIndex?: number; name: string; serialNumber: string; picture?: string };
export type EntryDetails = {
  hostEmployeeId: string;
  subject: string;
  agenda: string;
  location: string;
};

export const emptyEntry = (): EntryDetails => ({ hostEmployeeId: '', subject: '', agenda: '', location: '' });

export function entryPayload(entry: EntryDetails, category: string) {
  return {
    hostEmployeeId: entry.hostEmployeeId,
    meeting: { category, subject: entry.subject, agenda: entry.agenda, location: entry.location.trim() || undefined },
  };
}

export function EntryDetailsFields({ value, onChange, employeeIdReadOnly = false, employeeIdLabel = 'Host employee ID' }: {
  value: EntryDetails;
  onChange: Dispatch<SetStateAction<EntryDetails>>;
  employeeIdReadOnly?: boolean;
  employeeIdLabel?: string;
}) {
  const set = (key: keyof EntryDetails, text: string) =>
    onChange(previous => ({ ...previous, [key]: text }));

  return <Panel title="Entry details" subtitle="Confirm the host employee ID and meeting details." icon={<IdcardOutlined />}>
    <fieldset className="entry-fields">
      <div className="form-grid">
        <Field id="entry-employee" label={employeeIdLabel}><input id="entry-employee" readOnly={employeeIdReadOnly} required maxLength={32} value={value.hostEmployeeId} onChange={event => set('hostEmployeeId', event.target.value)} /></Field>
        <Field id="entry-subject" label="Meeting subject"><input id="entry-subject" required minLength={2} maxLength={120} value={value.subject} onChange={event => set('subject', event.target.value)} /></Field>
        <Field id="entry-location" label="Location (optional)"><input id="entry-location" maxLength={120} value={value.location} onChange={event => set('location', event.target.value)} /></Field>
        <Field id="entry-agenda" label="Meeting agenda"><textarea id="entry-agenda" required minLength={2} maxLength={1000} rows={3} value={value.agenda} onChange={event => set('agenda', event.target.value)} /></Field>
      </div>
    </fieldset>
  </Panel>;
}

export function DeclaredGadgets({ gadgets }: { gadgets?: Gadget[] }) {
  if (!gadgets?.length) return null;
  return <section className="declared-gadgets"><h3>Declared gadgets</h3><ol className="gadget-list">
    {gadgets.map((item, index) => <li className="gadget-row" key={item.serialNumber || index}>
      <strong>{String(index + 1).padStart(2, '0')} - {item.name}</strong>
      {typeof item.personIndex === 'number' && <span>Visitor {item.personIndex + 1}</span>}
      <span>Serial {item.serialNumber}</span>
      {item.picture && <img src={item.picture} alt={'Photo of ' + item.name} />}
    </li>)}
  </ol></section>;
}
