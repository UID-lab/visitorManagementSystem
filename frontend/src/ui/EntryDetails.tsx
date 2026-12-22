import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { IdcardOutlined, LaptopOutlined, PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import { Field, Panel } from './components';

export type Gadget = { clientId?: number; name: string; serialNumber: string; picture?: string };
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
    gadgets: entry.gadgets.map(gadget => ({
      name: gadget.name.trim(),
      serialNumber: gadget.serialNumber.trim(),
      ...(gadget.picture ? { picture: gadget.picture } : {}),
    })),
  };
}

async function compressGadgetPhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file for the gadget photo.');
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The selected image could not be opened. Try a JPEG, PNG or WebP photo.'));
      image.src = source;
    });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image capture is unavailable in this browser.');
    for (const maxDimension of [960, 720, 560, 420, 320]) {
      const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [.82, .72, .62, .52, .42]) {
        const encoded = canvas.toDataURL('image/jpeg', quality);
        const base64 = encoded.slice(encoded.indexOf(',') + 1);
        const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
        const bytes = Math.floor(base64.length * 3 / 4) - padding;
        // The API accepts at most 36 KB per gadget image.
        if (bytes <= 34_000) return encoded;
      }
    }
    throw new Error('This gadget photo is too large. Choose a smaller image and try again.');
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function EntryDetailsFields({ value, onChange, onBusy, employeeIdReadOnly = false, employeeIdLabel = 'Host employee ID' }: {
  value: EntryDetails;
  onChange: Dispatch<SetStateAction<EntryDetails>>;
  onBusy?: (busy: boolean) => void;
  employeeIdReadOnly?: boolean;
  employeeIdLabel?: string;
}) {
  const [photoError, setPhotoError] = useState('');
  const pendingPhotos = useRef(0);
  const nextGadgetId = useRef(0);
  const set = (key: 'hostEmployeeId' | 'subject' | 'agenda' | 'location', text: string) =>
    onChange(previous => ({ ...previous, [key]: text }));
  const updateGadget = (id: number, patch: Partial<Gadget>) =>
    onChange(previous => ({ ...previous, gadgets: previous.gadgets.map((gadget, index) =>
      (gadget.clientId ?? index + 1) === id ? { ...gadget, ...patch } : gadget) }));
  const addGadget = () => {
    const clientId = ++nextGadgetId.current;
    onChange(previous => previous.gadgets.length >= 6 ? previous :
      ({ ...previous, gadgets: [...previous.gadgets, { clientId, name: '', serialNumber: '' }] }));
  };
  const removeGadget = (id: number) =>
    onChange(previous => ({ ...previous, gadgets: previous.gadgets.filter((gadget, index) =>
      (gadget.clientId ?? index + 1) !== id) }));
  const capturePhoto = async (id: number, file?: File) => {
    if (!file) return;
    setPhotoError('');
    pendingPhotos.current += 1;
    onBusy?.(true);
    try {
      const picture = await compressGadgetPhoto(file);
      updateGadget(id, { picture });
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'Could not process this gadget photo.');
    } finally {
      pendingPhotos.current = Math.max(0, pendingPhotos.current - 1);
      onBusy?.(pendingPhotos.current > 0);
    }
  };

  return <Panel title="Entry details" subtitle="Confirm the host employee ID and meeting details. Declare each gadget and attach a photo if available." icon={<IdcardOutlined />}>
    <fieldset className="entry-fields">
      <div className="form-grid">
        <Field id="entry-employee" label={employeeIdLabel}><input id="entry-employee" readOnly={employeeIdReadOnly} required maxLength={32} value={value.hostEmployeeId} onChange={event => set('hostEmployeeId', event.target.value)} /></Field>
        <Field id="entry-subject" label="Meeting subject"><input id="entry-subject" required minLength={2} maxLength={120} value={value.subject} onChange={event => set('subject', event.target.value)} /></Field>
        <Field id="entry-location" label="Location (optional)"><input id="entry-location" maxLength={120} value={value.location} onChange={event => set('location', event.target.value)} /></Field>
        <Field id="entry-agenda" label="Meeting agenda"><textarea id="entry-agenda" required minLength={2} maxLength={1000} rows={3} value={value.agenda} onChange={event => set('agenda', event.target.value)} /></Field>
      </div>
      <section className="gadget-review" aria-labelledby="declared-gadgets-heading">
        <div className="booking-person-heading">
          <h3 id="declared-gadgets-heading"><LaptopOutlined aria-hidden="true" /> Declared gadgets <small>Optional · up to 6</small></h3>
          <button type="button" className="button button--secondary" disabled={value.gadgets.length >= 6} onClick={addGadget}>
            <PlusOutlined aria-hidden="true" /> Add gadget
          </button>
        </div>
        {value.gadgets.length === 0 && <p className="muted">No gadgets added. Add a device to record its name, serial number and photo.</p>}
        <ol className="gadget-list gadget-editor-list">
          {value.gadgets.map((gadget, index) => <li className="gadget-row" key={gadget.clientId ?? index}>
            <div className="form-grid">
              <Field id={`entry-gadget-name-${index}`} label={`Gadget ${index + 1} name`}>
                <input id={`entry-gadget-name-${index}`} required minLength={1} maxLength={120} value={gadget.name}
                  placeholder="e.g. Laptop" onChange={event => updateGadget(gadget.clientId ?? index + 1, { name: event.target.value })} />
              </Field>
              <Field id={`entry-gadget-serial-${index}`} label="Serial number">
                <input id={`entry-gadget-serial-${index}`} required minLength={1} maxLength={80} value={gadget.serialNumber}
                  placeholder="Device serial number" onChange={event => updateGadget(gadget.clientId ?? index + 1, { serialNumber: event.target.value })} />
              </Field>
            </div>
            <div className="gadget-photo-control">
              {gadget.picture && <img src={gadget.picture} alt={`Captured ${gadget.name || 'gadget'}`} />}
              <Field id={`entry-gadget-photo-${index}`} label="Gadget photo (optional)">
                <input id={`entry-gadget-photo-${index}`} type="file" accept="image/*" capture="environment"
                  aria-label={`Capture or upload a photo for gadget ${index + 1}`}
                  onChange={event => { void capturePhoto(gadget.clientId ?? index + 1, event.target.files?.[0]); event.currentTarget.value = ''; }} />
              </Field>
              <button type="button" className="button button--secondary" onClick={() => removeGadget(gadget.clientId ?? index + 1)}>
                <DeleteOutlined aria-hidden="true" /> Remove gadget
              </button>
            </div>
          </li>)}
        </ol>
        {photoError && <p className="identity-capture__error" role="alert">{photoError}</p>}
      </section>
    </fieldset>
  </Panel>;
}

export function DeclaredGadgets({ gadgets }: { gadgets?: Gadget[] }) {
  if (!gadgets?.length) return null;
  return <section className="declared-gadgets"><h3>Declared gadgets</h3><ol className="gadget-list">
    {gadgets.map((item, index) => <li className="gadget-row" key={item.serialNumber || index}>
      <strong>{String(index + 1).padStart(2, '0')} - {item.name}</strong>
      <span>Serial {item.serialNumber}</span>
      {item.picture && <img src={item.picture} alt={'Photo of ' + item.name} />}
    </li>)}
  </ol></section>;
}
