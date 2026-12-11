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
  const faceVideo = useRef<HTMLVideoElement>(null);
  const idVideo = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream>();
  const mounted = useRef(true);
  const [live, setLive] = useState<keyof IdentityEvidence>();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function stop() {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = undefined;
    if (faceVideo.current) faceVideo.current.srcObject = null;
    if (idVideo.current) idVideo.current.srcObject = null;
  }
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop(); };
  }, []);

  async function start(field: keyof IdentityEvidence) {
    setError('');
    setBusy(true);
    try {
      const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: field === 'face' ? 'user' : 'environment' }, width: { ideal: 960 } }, audio: false });
      if (!mounted.current) { camera.getTracks().forEach(track => track.stop()); return; }
      stream.current = camera;
      const preview = field === 'face' ? faceVideo.current : idVideo.current;
      if (preview) preview.srcObject = camera;
      setLive(field);
    } catch {
      if (mounted.current) setError('Could not open the camera. Allow camera access in your browser and macOS settings, then try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function capture(field: keyof IdentityEvidence) {
    const preview = field === 'face' ? faceVideo.current : idVideo.current;
    if (!preview) return;
    try {
      onChange({ [field]: jpeg(document.createElement('canvas'), preview, preview.videoWidth, preview.videoHeight) });
      stop();
      setLive(undefined);
      setReady(false);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function uploadFace(file: File | undefined) {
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
        if (mounted.current) onChange({ face: data });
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
        <video ref={faceVideo} hidden={live !== 'face'} autoPlay playsInline muted onCanPlay={() => { if (stream.current) setReady(true); }} />
        {live !== 'face' && (value?.face ? <img src={value.face} alt="Captured face" /> : <UserOutlined aria-hidden="true" />)}
      </div>
      <div className="button-group">
        <button type="button" className="button button--secondary" disabled={busy || (live === 'face' ? !ready : Boolean(live))} onClick={() => live === 'face' ? capture('face') : start('face')}>
          <CameraOutlined aria-hidden="true" /> {live === 'face' ? 'Capture photo' : value?.face ? 'Retake photo' : 'Open camera'}
        </button>
        {live === 'face' && <button type="button" className="button button--secondary" onClick={() => { stop(); setLive(undefined); setReady(false); }}>Close camera</button>}
      </div>
      <Field id={id + '-face'} label="Or upload a face photo">
        <input id={id + '-face'} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || Boolean(live)}
          onChange={event => { void uploadFace(event.target.files?.[0]); event.target.value = ''; }} />
      </Field>
    </div>
    <div className="identity-capture__card">
      <h3><IdcardOutlined aria-hidden="true" /> Government ID <small>Required</small></h3>
      <div className="identity-capture__preview">
        <video ref={idVideo} hidden={live !== 'governmentId'} autoPlay playsInline muted onCanPlay={() => { if (stream.current) setReady(true); }} />
        {live !== 'governmentId' && (value?.governmentId
          ? <img className="identity-capture__document" src={value.governmentId} alt="Captured government ID" />
          : <IdcardOutlined aria-hidden="true" />)}
      </div>
      <div className="button-group">
        <button type="button" className="button button--secondary"
          disabled={busy || (live === 'governmentId' ? !ready : Boolean(live))}
          onClick={() => live === 'governmentId' ? capture('governmentId') : start('governmentId')}>
          <CameraOutlined aria-hidden="true" /> {live === 'governmentId' ? 'Capture government ID' : value?.governmentId ? 'Retake government ID' : 'Open ID camera'}
        </button>
        {live === 'governmentId' && <button type="button" className="button button--secondary"
          onClick={() => { stop(); setLive(undefined); setReady(false); }}>Close ID camera</button>}
      </div>
      <p>Place the ID inside the frame. Keep the visible details readable and mask numbers reception does not need.</p>
    </div>
    {error && <p className="identity-capture__error" role="alert">{error}</p>}
  </div>;
}
