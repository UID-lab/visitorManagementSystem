import { useEffect, useId, useRef, useState } from 'react';
import { AudioOutlined, EditOutlined } from '@ant-design/icons';
import { WorkspaceSelect } from './Controls';
import { Field } from './components';

const language = 'en-IN';
type Recognition = {
  lang: string; processLocally: boolean;
  start: () => void; abort: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type LocalEngine = {
  new(): Recognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
  install?: (options: { langs: string[]; processLocally: true }) => Promise<boolean>;
};
const options = { langs: [language], processLocally: true as const };
let installing: Promise<boolean> | undefined;

async function prepare(engine: LocalEngine) {
  if (installing) return installing;
  const availability = await engine.available?.(options);
  if (availability === 'available') return true;
  if (!engine.install || !['downloadable', 'downloading'].includes(availability ?? '')) return false;
  installing ??= engine.install(options).finally(() => { installing = undefined; });
  return installing;
}

type Target = { label: string; apply: (text: string) => void };

export function LocalDictation({ targets, label }: { targets: Target[]; label: string }) {
  const fieldId = useId();
  const engine = (window as Window & { SpeechRecognition?: LocalEngine }).SpeechRecognition;
  const [voice, setVoice] = useState(false);
  const [target, setTarget] = useState('');
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState('');
  const session = useRef<Recognition>();
  const generation = useRef(0);

  function stop() {
    generation.current++;
    const current = session.current;
    session.current = undefined;
    if (current) {
      current.onend = current.onerror = current.onresult = null;
      current.abort();
    }
  }
  useEffect(() => () => stop(), []);

  async function listen(value: string) {
    const field = targets[Number(value)];
    if (!field || !engine?.available) return;
    const attempt = ++generation.current;
    setTarget(value);
    setActive(true);
    setMessage('Preparing voice input…');
    const finish = () => {
      if (attempt !== generation.current) return;
      session.current = undefined;
      setActive(false);
      setTarget('');
    };
    try {
      const ready = await prepare(engine);
      if (attempt !== generation.current) return;
      if (!ready) {
        setMessage('Local dictation is unavailable. Try again while connected, or continue typing.');
        finish();
        return;
      }
      const recognition = new engine();
      if (!('processLocally' in recognition)) throw new Error('Local recognition unavailable');
      recognition.lang = language;
      recognition.processLocally = true;
      if (!recognition.processLocally) throw new Error('Local recognition unavailable');
      session.current = recognition;
      recognition.onresult = event => {
        const transcript = event.results[0]?.[0]?.transcript.trim();
        if (transcript && attempt === generation.current) {
          field.apply(transcript);
          setMessage('');
        }
      };
      recognition.onerror = event => setMessage(event.error === 'not-allowed'
        ? 'Allow microphone access in your browser or continue typing.'
        : 'Speech could not be recognized. Select the field to try again.');
      recognition.onend = () => {
        setMessage(previous => previous === 'Listening…' ? '' : previous);
        finish();
      };
      setMessage('Listening…');
      recognition.start();
    } catch {
      if (attempt !== generation.current) return;
      finish();
      setMessage('Could not start local dictation. Select the field to retry or continue typing.');
    }
  }

  return <div className="local-dictation">
    <div className="booking-segments" role="group" aria-label={label}>
      <button type="button" aria-pressed={!voice} onClick={() => {
        stop(); setVoice(false); setActive(false); setTarget(''); setMessage('');
      }}><EditOutlined /> Type mode</button>
      <button type="button" aria-pressed={voice} onClick={() => setVoice(true)}><AudioOutlined /> Voice mode</button>
    </div>
    {voice && <div className="local-dictation__controls">
      <Field id={fieldId} label="Dictate into">
        <WorkspaceSelect id={fieldId} value={target} onChange={listen} disabled={active || !engine?.available}
          options={targets.map((field, index) => ({ label: field.label, value: String(index) }))} />
      </Field>
      <p role="status" hidden={!message && Boolean(engine?.available)}>
        {engine?.available ? message : 'On-device dictation is unavailable in this browser.'}
      </p>
    </div>}
  </div>;
}
