import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { CameraOutlined, DeleteOutlined, LaptopOutlined, PlusOutlined } from '@ant-design/icons';
import type { Gadget } from './EntryDetails';
import { Field } from './components';

function compressPhoto(source: CanvasImageSource, width: number, height: number): string {
  if (!width || !height) throw new Error('The camera image could not be read. Try capturing again.');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Image capture is unavailable in this browser.');
  for (const dimension of [960, 720, 560, 420, 320]) {
    const scale = Math.min(1, dimension / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    for (const quality of [.82, .72, .62, .52, .42]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      const encoded = data.slice(data.indexOf(',') + 1);
      const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
      if (Math.floor(encoded.length * 3 / 4) - padding <= 34_000) return data;
    }
  }
  throw new Error('This gadget photo is too large. Move closer and capture again.');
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
  const [liveId, setLiveId] = useState<number>();
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const nextId = useRef(0);
  const stream = useRef<MediaStream>();
  const video = useRef<HTMLVideoElement>(null);
  const mounted = useRef(true);
  const busy = starting || liveId !== undefined;

  function stop() {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = undefined;
    if (video.current) video.current.srcObject = null;
  }
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop(); };
  }, []);
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);

  const add = () => {
    if (disabled || busy) return;
    onChange(previous => previous.length >= 6 ? previous
      : [...previous, { clientId: ++nextId.current, personIndex, name: '', serialNumber: '' }]);
  };
  const patch = (id: number, changes: Partial<Gadget>) =>
    onChange(previous => previous.map((gadget, index) => (gadget.clientId ?? index + 1) === id ? { ...gadget, ...changes } : gadget));
  const remove = (id: number) => {
    if (liveId === id) { stop(); setLiveId(undefined); setReady(false); }
    onChange(previous => previous.filter((gadget, index) => (gadget.clientId ?? index + 1) !== id));
  };

  async function startCamera(id: number) {
    setError('');
    setStarting(true);
    try {
      const camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 } }, audio: false,
      });
      if (!mounted.current) { camera.getTracks().forEach(track => track.stop()); return; }
      stop();
      stream.current = camera;
      setLiveId(id);
      setReady(false);
      requestAnimationFrame(() => { if (video.current) video.current.srcObject = camera; });
    } catch {
      if (mounted.current) setError('Could not open the camera. Allow camera access in your browser settings, then try again.');
    } finally {
      if (mounted.current) setStarting(false);
    }
  }
  function closeCamera() {
    stop();
    setLiveId(undefined);
    setReady(false);
  }
  function capture(id: number) {
    const preview = video.current;
    if (!preview) return;
    try {
      patch(id, { picture: compressPhoto(preview, preview.videoWidth, preview.videoHeight) });
      closeCamera();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not capture this gadget photo.');
    }
  }

  return <section className="gadget-review gate-gadget-capture" aria-label={`Optional gadgets for ${visitorLabel}`}>
    <div className="booking-person-heading">
      <h3><LaptopOutlined aria-hidden="true" /> Gadgets for {visitorLabel} <small>Optional · up to 6</small></h3>
      <button type="button" className="button button--secondary" disabled={disabled || value.length >= 6 || busy} onClick={add}>
        <PlusOutlined aria-hidden="true" /> Add gadget
      </button>
    </div>
    {value.length === 0 && <p className="muted">No gadgets added. You can skip this section and continue check-in.</p>}
    <ol className="gadget-list gadget-editor-list">
      {value.map((gadget, index) => {
        const id = gadget.clientId ?? index + 1;
        const live = liveId === id;
        return <li className="gadget-row" key={id}>
          <div className="form-grid">
            <Field id={`gadget-${personIndex}-${id}-name`} label={`Gadget ${index + 1} name`}>
              <input id={`gadget-${personIndex}-${id}-name`} required minLength={1} maxLength={120} autoComplete="off"
                disabled={disabled} value={gadget.name} placeholder="e.g. Laptop"
                onChange={event => patch(id, { name: event.target.value })} />
            </Field>
            <Field id={`gadget-${personIndex}-${id}-serial`} label="Serial number">
              <input id={`gadget-${personIndex}-${id}-serial`} required minLength={1} maxLength={80} autoComplete="off"
                disabled={disabled} value={gadget.serialNumber} placeholder="Device serial number"
                onChange={event => patch(id, { serialNumber: event.target.value })} />
            </Field>
          </div>
          <div className="identity-capture__card gadget-photo-card">
            <h3><CameraOutlined aria-hidden="true" /> Gadget photo <small>Optional</small></h3>
            <div className="identity-capture__preview">
              {live
                ? <video ref={video} autoPlay playsInline muted aria-label={`Live camera preview for gadget ${index + 1}`}
                    onCanPlay={() => { if (stream.current) setReady(true); }} />
                : gadget.picture
                  ? <img src={gadget.picture} alt={`Captured ${gadget.name || 'gadget'}`} />
                  : <LaptopOutlined aria-hidden="true" />}
            </div>
            <p className="muted">Capture the gadget with the camera. Uploads are not accepted.</p>
            <div className="button-group">
              {live ? <>
                <button type="button" className="button button--secondary" disabled={!ready}
                  aria-label={`Capture photo of gadget ${index + 1}`} onClick={() => capture(id)}>
                  <CameraOutlined aria-hidden="true" /> Capture photo
                </button>
                <button type="button" className="button button--secondary" onClick={closeCamera}>Close camera</button>
              </> : <>
                <button type="button" className="button button--secondary" disabled={disabled || busy}
                  aria-label={`${gadget.picture ? 'Retake' : 'Open'} camera for gadget ${index + 1}`}
                  onClick={() => void startCamera(id)}>
                  <CameraOutlined aria-hidden="true" /> {gadget.picture ? 'Retake photo' : 'Open camera'}
                </button>
                {gadget.picture && <button type="button" className="button button--secondary" disabled={disabled || busy}
                  onClick={() => patch(id, { picture: undefined })}>Remove photo</button>}
              </>}
              <button type="button" className="button button--secondary" disabled={disabled || (busy && !live)} onClick={() => remove(id)}>
                <DeleteOutlined aria-hidden="true" /> Remove gadget
              </button>
            </div>
          </div>
        </li>;
      })}
    </ol>
    {busy && <p className="muted" role="status">{starting ? 'Opening camera…' : 'Camera open — capture the gadget photo to continue.'}</p>}
    {error && <p className="identity-capture__error" role="alert">{error}</p>}
  </section>;
}
