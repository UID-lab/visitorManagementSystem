import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { CameraOutlined, DeleteOutlined, LaptopOutlined, PlusOutlined } from '@ant-design/icons';
import type { Gadget } from './EntryDetails';

async function compressPhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file for the gadget photo.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The selected image could not be opened. Choose a JPEG, PNG or WebP photo.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image capture is unavailable in this browser.');
    for (const dimension of [960, 720, 560, 420, 320]) {
      const scale = Math.min(1, dimension / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [.82, .72, .62, .52, .42]) {
        const data = canvas.toDataURL('image/jpeg', quality);
        const encoded = data.slice(data.indexOf(',') + 1);
        const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
        if (Math.floor(encoded.length * 3 / 4) - padding <= 34_000) return data;
      }
    }
    throw new Error('This gadget photo is too large. Choose a smaller image and try again.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function GadgetCaptureFields({ value, onChange, personIndex, visitorLabel, onBusy, disabled = false }: {
  value: Gadget[];
  onChange: Dispatch<SetStateAction<Gadget[]>>;
  personIndex: number;
  visitorLabel: string;
  onBusy?: (busy: boolean) => void;
  disabled?: boolean;
}) {
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number>();
  const nextId = useRef(0);
  const add = () => {
    if (disabled || busyId !== undefined) return;
    onChange(previous => previous.length >= 6 ? previous
      : [...previous, { clientId: ++nextId.current, personIndex, name: '', serialNumber: '' }]);
  };
  const patch = (id: number, changes: Partial<Gadget>) =>
    onChange(previous => previous.map((gadget, index) => (gadget.clientId ?? index + 1) === id ? { ...gadget, ...changes } : gadget));
  const remove = (id: number) =>
    onChange(previous => previous.filter((gadget, index) => (gadget.clientId ?? index + 1) !== id));
  const photo = async (id: number, file?: File) => {
    if (!file) return;
    setError('');
    setBusyId(id);
    onBusy?.(true);
    try { patch(id, { picture: await compressPhoto(file) }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not process this gadget photo.'); }
    finally { setBusyId(undefined); onBusy?.(false); }
  };

  return <section className="gadget-review gate-gadget-capture" aria-label={`Optional gadgets for ${visitorLabel}`}>
    <div className="booking-person-heading">
      <h3><LaptopOutlined aria-hidden="true" /> Gadgets <small>Optional · up to 6 for this visitor</small></h3>
      <button type="button" className="button button--secondary" disabled={disabled || value.length >= 6 || busyId !== undefined} onClick={add}>
        <PlusOutlined aria-hidden="true" /> Add gadget
      </button>
    </div>
    {value.length === 0 && <p className="muted">No gadgets added. You can skip this section and continue check-in.</p>}
    <ol className="gadget-list gadget-editor-list">
      {value.map((gadget, index) => {
        const id = gadget.clientId ?? index + 1;
        return <li className="gadget-row" key={id}>
          <div className="form-grid">
            <label>Gadget {index + 1} name
              <input required minLength={1} maxLength={120} disabled={disabled} value={gadget.name} placeholder="e.g. Laptop"
                onChange={event => patch(id, { name: event.target.value })} />
            </label>
            <label>Serial number
              <input required minLength={1} maxLength={80} disabled={disabled} value={gadget.serialNumber} placeholder="Device serial number"
                onChange={event => patch(id, { serialNumber: event.target.value })} />
            </label>
          </div>
          <div className="gadget-photo-control">
            {gadget.picture && <img src={gadget.picture} alt={`Captured ${gadget.name || 'gadget'}`} />}
            <label>Gadget photo (optional)
              <input type="file" accept="image/*" capture="environment"
                aria-label={`Capture or upload a photo for gadget ${index + 1}`}
                disabled={disabled || busyId !== undefined}
                onChange={event => { void photo(id, event.target.files?.[0]); event.currentTarget.value = ''; }} />
            </label>
            <button type="button" className="button button--secondary" disabled={disabled || busyId !== undefined} onClick={() => remove(id)}>
              <DeleteOutlined aria-hidden="true" /> Remove gadget
            </button>
          </div>
        </li>;
      })}
    </ol>
    {busyId !== undefined && <p className="muted" role="status">Processing gadget photo…</p>}
    {error && <p className="identity-capture__error" role="alert">{error}</p>}
  </section>;
}
