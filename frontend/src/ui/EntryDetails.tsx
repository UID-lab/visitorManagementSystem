import { useState } from 'react';
import { PictureOutlined, IdcardOutlined } from '@ant-design/icons';
import { Field, Panel } from './components';

export type Gadget = { name: string; serialNumber: string; picture?: string };
export type EntryDetails = {
  hostEmployeeId: string;
  subject: string;
  agenda: string;
  location: string;
  gadgets: Gadget[];
};

export const emptyEntry = (): EntryDetails => ({ hostEmployeeId: '', subject: '', agenda: '', location: '', gadgets: [] });

export function entryPayload(entry: EntryDetails, category: string) {
  return {
    hostEmployeeId: entry.hostEmployeeId,
    meeting: { category, subject: entry.subject, agenda: entry.agenda, location: entry.location.trim() || undefined },
    gadgets: entry.gadgets,
  };
}

async function encodePicture(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10_000_000) {
    throw new Error('Choose a JPEG, PNG or WebP image smaller than 10 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    for (const edge of [400, 300, 220]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) break;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL('image/jpeg', 0.72);
      if (result.length <= 48000) return result;
    }
    throw new Error('The image is too detailed. Choose a smaller picture.');
  } finally { bitmap.close(); }
}

export function EntryDetailsFields({ value, onChange, onBusy, employeeIdReadOnly = false }: { value: EntryDetails; onChange: (value: EntryDetails) => void; onBusy: (busy: boolean) => void; employeeIdReadOnly?: boolean }) {
  const [pictureError, setPictureError] = useState('');
  const [processing, setProcessing] = useState(false);
  const set = (key: 'hostEmployeeId' | 'subject' | 'agenda' | 'location', text: string) => onChange({ ...value, [key]: text });
  const update = (index: number, patch: Partial<Gadget>) => onChange({
    ...value, gadgets: value.gadgets.map((gadget, position) => position === index ? { ...gadget, ...patch } : gadget),
  });
  async function selectPicture(index: number, file: File | undefined) {
    if (!file) return;
    setPictureError('');
    setProcessing(true);
    onBusy(true);
    try { update(index, { picture: await encodePicture(file) }); }
    catch (error) { setPictureError(error instanceof Error ? error.message : 'Could not read the picture.'); }
    finally { setProcessing(false); onBusy(false); }
  }

  return <Panel title="Entry details" subtitle={employeeIdReadOnly ? "The employee ID comes from the selected host. Declared gadgets require approval." : "The host confirms their employee ID. Declared gadgets require approval."} icon={<IdcardOutlined />}>
    <fieldset className="entry-fields" disabled={processing}>
      <div className="form-grid">
        <Field id="entry-employee" label="Host employee ID"><input id="entry-employee" readOnly={employeeIdReadOnly} required maxLength={32} value={value.hostEmployeeId} onChange={event => set('hostEmployeeId', event.target.value)} /></Field>
        <Field id="entry-subject" label="Meeting subject"><input id="entry-subject" required minLength={2} maxLength={120} value={value.subject} onChange={event => set('subject', event.target.value)} /></Field>
        <Field id="entry-location" label="Location (optional)"><input id="entry-location" maxLength={120} value={value.location} onChange={event => set('location', event.target.value)} /></Field>
        <Field id="entry-agenda" label="Meeting agenda"><textarea id="entry-agenda" required minLength={2} maxLength={1000} rows={3} value={value.agenda} onChange={event => set('agenda', event.target.value)} /></Field>
      </div>
      <h3>Gadgets to bring</h3>
      <ol className="gadget-list">
        {value.gadgets.map((gadget, index) => <li key={index} className="gadget-row">
          <strong>{String(index + 1).padStart(2, '0')} - {gadget.name || 'Gadget'}</strong>
          {gadget.picture && <img src={gadget.picture} alt={`Photo of ${gadget.name || 'declared gadget'}`} />}
          <div className="form-grid">
            <Field id={`gadget-name-${index}`} label="Gadget name"><input id={`gadget-name-${index}`} required maxLength={120} value={gadget.name} onChange={event => update(index, { name: event.target.value })} /></Field>
            <Field id={`gadget-serial-${index}`} label="Serial number"><input id={`gadget-serial-${index}`} required maxLength={80} value={gadget.serialNumber} onChange={event => update(index, { serialNumber: event.target.value })} /></Field>
            <Field id={`gadget-picture-${index}`} label="Picture (optional)"><div className="file-control">
              <input id={`gadget-picture-${index}`} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => void selectPicture(index, event.target.files?.[0])} />
              <span aria-hidden="true"><PictureOutlined /> {gadget.picture ? 'Replace photo' : 'Upload photo'}</span>
              <small aria-hidden="true">{gadget.picture ? 'Photo attached' : 'JPEG, PNG or WebP'}</small>
            </div></Field>
          </div>
          <button type="button" className="button button--secondary button--small" onClick={() => onChange({ ...value, gadgets: value.gadgets.filter((_, position) => position !== index) })}>Remove item {index + 1}</button>
        </li>)}
      </ol>
      {processing && <p role="status">Preparing picture…</p>}
      {pictureError && <p role="alert" className="field-error">{pictureError}</p>}
      <button type="button" className="button button--secondary" disabled={value.gadgets.length === 6}
        onClick={() => onChange({ ...value, gadgets: [...value.gadgets, { name: '', serialNumber: '' }] })}>Add gadget</button>
    </fieldset>
  </Panel>;
}

export function DeclaredGadgets({ gadgets }: { gadgets?: Gadget[] }) {
  if (!gadgets?.length) return null;
  return <section className="declared-gadgets"><h3>Declared gadgets</h3><ol className="gadget-list">
    {gadgets.map((item, index) => <li className="gadget-row" key={item.serialNumber}>
      <strong>{String(index + 1).padStart(2, '0')} - {item.name}</strong>
      <span>Serial {item.serialNumber}</span>
      {item.picture && <img src={item.picture} alt={`Photo of ${item.name}`} />}
    </li>)}
  </ol></section>;
}
