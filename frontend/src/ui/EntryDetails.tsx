import { useEffect, useRef, useState } from 'react';
import { CameraOutlined, IdcardOutlined } from '@ant-design/icons';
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

function encodePicture(video: HTMLVideoElement) {
  const canvas = document.createElement('canvas');
  for (const edge of [400, 300, 220]) {
    const scale = Math.min(1, edge / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) break;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL('image/jpeg', 0.72);
    if (result.length <= 48000) return result;
  }
  throw new Error('The picture is too detailed. Move farther away and try again.');
}

export function EntryDetailsFields({ value, onChange, onBusy, employeeIdReadOnly = false, employeeIdLabel = 'Host employee ID' }: { value: EntryDetails; onChange: (value: EntryDetails) => void; onBusy: (busy: boolean) => void; employeeIdReadOnly?: boolean; employeeIdLabel?: string }) {
  const [pictureError, setPictureError] = useState('');
  const [camera, setCamera] = useState<number>();
  const [ready, setReady] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream>();
  const request = useRef(0);
  const stop = () => { request.current++; stream.current?.getTracks().forEach(track => track.stop()); stream.current = undefined; };
  useEffect(() => () => stop(), []);
  const attach = (element: HTMLVideoElement | null) => {
    video.current = element;
    if (element && stream.current && element.srcObject !== stream.current) element.srcObject = stream.current;
  };
  const close = () => {
    stop(); setCamera(undefined); setReady(false); onBusy(false);
  };
  const set = (key: 'hostEmployeeId' | 'subject' | 'agenda' | 'location', text: string) => onChange({ ...value, [key]: text });
  const update = (index: number, patch: Partial<Gadget>) => onChange({
    ...value, gadgets: value.gadgets.map((gadget, position) => position === index ? { ...gadget, ...patch } : gadget),
  });
  async function startCamera(index: number) {
    setPictureError('');
    setCamera(index);
    onBusy(true);
    const attempt = ++request.current;
    try {
      const opened = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 } }, audio: false });
      if (attempt !== request.current) { opened.getTracks().forEach(track => track.stop()); return; }
      stream.current = opened;
      attach(video.current);
    } catch {
      if (attempt !== request.current) return;
      setPictureError('Could not open the gadget camera. Check your camera permissions and try again.');
      close();
    }
  }

  function capture(index: number) {
    if (!video.current?.videoWidth) return;
    try {
      update(index, { picture: encodePicture(video.current) });
      close();
    } catch (error) {
      setPictureError(error instanceof Error ? error.message : 'Could not capture the picture.');
    }
  }

  return <Panel title="Entry details" subtitle={employeeIdReadOnly ? "The employee ID comes from the selected host. Declared gadgets require approval." : "The host confirms their employee ID. Declared gadgets require approval."} icon={<IdcardOutlined />}>
    <fieldset className="entry-fields">
      <div className="form-grid">
        <Field id="entry-employee" label={employeeIdLabel}><input id="entry-employee" readOnly={employeeIdReadOnly} required maxLength={32} value={value.hostEmployeeId} onChange={event => set('hostEmployeeId', event.target.value)} /></Field>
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
            <div className="field">
              {camera === index ? <>
                <div className="identity-capture__preview"><video ref={attach} autoPlay playsInline muted onCanPlay={() => setReady(true)} /></div>
                <div className="button-group">
                  <button type="button" className="button button--secondary" disabled={!ready} onClick={() => capture(index)}>Take gadget photo</button>
                  <button type="button" className="button button--secondary" onClick={close}>Close camera</button>
                </div>
              </> : <button type="button" className="button button--secondary" disabled={camera !== undefined} onClick={() => void startCamera(index)}>
                <CameraOutlined aria-hidden="true" /> {gadget.picture ? 'Retake gadget photo' : 'Capture gadget photo (optional)'}
              </button>}
            </div>
          </div>
          <button type="button" className="button button--secondary button--small" disabled={camera !== undefined} onClick={() => onChange({ ...value, gadgets: value.gadgets.filter((_, position) => position !== index) })}>Remove item {index + 1}</button>
        </li>)}
      </ol>
      {pictureError && <p role="alert" className="field-error">{pictureError}</p>}
      <button type="button" className="button button--secondary" disabled={value.gadgets.length === 6 || camera !== undefined}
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
