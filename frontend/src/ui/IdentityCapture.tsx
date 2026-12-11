import { useEffect, useRef, useState } from 'react';
import { CameraOutlined, IdcardOutlined, UserOutlined } from '@ant-design/icons';
import { Field } from './components';

export type IdentityEvidence = { face: string; governmentId: string };

function jpeg(canvas: HTMLCanvasElement, source: CanvasImageSource, width: number, height: number) {
  const context = canvas.getContext('2d');
  if (!context || !width || !height) throw new Error('The image could not be read.');
  for (const max of [960, 720, 540]) {
    const scale = Math.min(1, max / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', .78);
    if (image.length <= 85_350) return image;
  }
  throw new Error('This image is too large. Try another image and make sure the ID is readable.');
}

export function IdentityCapture({ id, value, onChange }: {
  id: string; value?: Partial<IdentityEvidence>; onChange: (patch: Partial<IdentityEvidence>) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream>();
  const mounted = useRef(true);
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function stop() {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = undefined;
  }
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop(); };
  }, []);

  async function start() {
    setError('');
    setBusy(true);
    try {
      const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 } }, audio: false });
      if (!mounted.current) { camera.getTracks().forEach(track => track.stop()); return; }
      stream.current = camera;
      if (video.current) video.current.srcObject = camera;
      setLive(true);
    } catch {
      if (mounted.current) setError('Could not open the camera. Allow access in your browser or upload a face photo.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function capture() {
    const preview = video.current;
    if (!preview) return;
    try {
      onChange({ face: jpeg(document.createElement('canvas'), preview, preview.videoWidth, preview.videoHeight) });
      stop();
      setLive(false);
      setReady(false);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function upload(file: File | undefined, field: keyof IdentityEvidence) {
    if (!file) return;
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError('Choose a JPEG, PNG, or WebP image under 10 MB.');
      return;
    }
    setBusy(true);
    try {
      const image = await createImageBitmap(file);
      try {
        const data = jpeg(document.createElement('canvas'), image, image.width, image.height);
        if (mounted.current) onChange({ [field]: data });
      } finally { image.close(); }
    } catch {
      if (mounted.current) setError('This image could not be processed. Try a smaller, readable photo.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return <div className="identity-capture">
    <div className="identity-capture__card">
      <h3><CameraOutlined aria-hidden="true" /> Face photo <small>Required</small></h3>
      <div className="identity-capture__preview">
        <video ref={video} hidden={!live} autoPlay playsInline muted onCanPlay={() => { if (stream.current) setReady(true); }} />
        {!live && (value?.face ? <img src={value.face} alt="Captured face" /> : <UserOutlined aria-hidden="true" />)}
      </div>
      <div className="button-group">
        <button type="button" className="button button--secondary" disabled={busy || (live && !ready)} onClick={live ? capture : start}>
          <CameraOutlined aria-hidden="true" /> {live ? 'Capture photo' : value?.face ? 'Retake photo' : 'Open camera'}
        </button>
        {live && <button type="button" className="button button--secondary" onClick={() => { stop(); setLive(false); setReady(false); }}>Close camera</button>}
      </div>
      <Field id={id + '-face'} label="Or upload a face photo">
        <input id={id + '-face'} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || live}
          onChange={event => { void upload(event.target.files?.[0], 'face'); event.target.value = ''; }} />
      </Field>
    </div>
    <div className="identity-capture__card">
      <h3><IdcardOutlined aria-hidden="true" /> Government ID <small>Required</small></h3>
      {value?.governmentId && <img className="identity-capture__document" src={value.governmentId} alt="Uploaded government ID" />}
      <Field id={id + '-document'} label={value?.governmentId ? 'Replace government ID image' : 'Upload government ID image'}>
        <input id={id + '-document'} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
          onChange={event => { void upload(event.target.files?.[0], 'governmentId'); event.target.value = ''; }} />
      </Field>
      <p>Upload a readable image of the ID. Mask numbers that reception does not need.</p>
    </div>
    {error && <p className="identity-capture__error" role="alert">{error}</p>}
  </div>;
}
