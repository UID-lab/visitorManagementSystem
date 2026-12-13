import { useEffect, useRef, useState } from 'react';
import { AudioOutlined, EditOutlined } from '@ant-design/icons';
import { spokenPhone } from '../lib/phoneSpeech';

type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal?: boolean };
type Recognition = {
  lang: string; processLocally: boolean; continuous?: boolean;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type LocalEngine = {
  new(): Recognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
  install?: (options: { langs: string[]; processLocally: true }) => Promise<boolean>;
};
const language = 'en-IN';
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

type Target = { id: string; label: string; apply: (text: string) => void; acceptsPhone?: (number: string) => boolean; acceptsEmail?: boolean };
let stopActive: (() => void) | undefined;

export function LocalDictation({ targets, label }: { targets: Target[]; label: string }) {
  const latest = useRef(targets);
  latest.current = targets;
  const engine = (window as Window & { SpeechRecognition?: LocalEngine }).SpeechRecognition;
  const [voice, setVoice] = useState(false);
  const [message, setMessage] = useState('');
  const session = useRef<Recognition>();
  const generation = useRef(0);
  const phoneTimer = useRef<number>();

  function stop() {
    generation.current++;
    window.clearTimeout(phoneTimer.current);
    const current = session.current;
    session.current = undefined;
    if (current) {
      current.onend = current.onerror = current.onresult = null;
      current.abort();
    }
    setMessage('');
  }
  const activeStop = useRef(stop);
  useEffect(() => () => {
    if (stopActive === activeStop.current) stopActive = undefined;
    activeStop.current();
  }, []);

  async function listen(id: string, advance: boolean) {
    const target = latest.current.find(field => field.id === id);
    if (!target || !engine?.available) {
      setMessage('On-device dictation is unavailable in this browser.');
      return;
    }
    stopActive?.();
    stopActive = activeStop.current;
    const attempt = ++generation.current;
    document.getElementById(id)?.focus();
    setMessage(`Preparing ${target.label.toLowerCase()}…`);
    try {
      const ready = await prepare(engine);
      if (attempt !== generation.current) return;
      if (!ready) { setMessage('Local dictation is unavailable. You can continue typing.'); return; }
      const recognition = new engine();
      if (!('processLocally' in recognition)) throw new Error();
      recognition.lang = language;
      recognition.processLocally = true;
      if (!recognition.processLocally) throw new Error();
      recognition.continuous = Boolean(target.acceptsPhone);
      session.current = recognition;
      let result = '';
      let failed = false;
      const acceptable = (value: string) => Boolean(value && (target.acceptsPhone?.(value) ?? true)
        && (!target.acceptsEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)));
      recognition.onresult = event => {
        if (attempt !== generation.current) return;
        const parts = Array.from(event.results).filter(item => item.isFinal !== false).map(item => item[0]?.transcript ?? '');
        result = target.acceptsPhone ? spokenPhone(parts) : parts.join(' ').trim();
        if (target.acceptsEmail) result = result.toLowerCase().replace(/\s+at\s+/g, '@').replace(/\s+dot\s+/g, '.').replace(/\s/g, '');
        if (target.acceptsPhone) {
          window.clearTimeout(phoneTimer.current);
          if (acceptable(result)) phoneTimer.current = window.setTimeout(() => recognition.stop(), 700);
        }
      };
      recognition.onerror = event => {
        failed = true;
        setMessage(event.error === 'not-allowed' ? 'Allow microphone access or continue typing.' : 'Could not hear the field. Click it to retry.');
      };
      recognition.onend = () => {
        if (attempt !== generation.current) return;
        window.clearTimeout(phoneTimer.current);
        session.current = undefined;
        if (failed) return;
        if (!acceptable(result)) { setMessage('No complete value was heard. Click the field to retry.'); return; }
        latest.current.find(field => field.id === id)?.apply(result);
        setMessage('');
        if (!advance) return;
        const index = latest.current.findIndex(field => field.id === id);
        const next = latest.current.slice(index + 1).find(field => document.getElementById(field.id));
        if (next) void listen(next.id, true);
      };
      setMessage(`Listening for ${target.label.toLowerCase()}…`);
      recognition.start();
    } catch {
      if (attempt === generation.current) setMessage('Could not start local dictation. Click the field to retry or continue typing.');
    }
  }

  useEffect(() => {
    if (!voice) return;
    const click = (event: MouseEvent) => {
      const id = (event.target as HTMLElement | null)?.id;
      if (id && latest.current.some(field => field.id === id)) void listen(id, false);
    };
    document.addEventListener('click', click);
    return () => document.removeEventListener('click', click);
  }, [voice]);

  return <div className="local-dictation">
    <div className="booking-segments" role="group" aria-label={label}>
      <button type="button" aria-pressed={!voice} onClick={() => { stop(); setVoice(false); }}><EditOutlined aria-hidden="true" /> Type mode</button>
      <button type="button" aria-pressed={voice} onClick={() => {
        setVoice(true);
        if (targets[0]) void listen(targets[0].id, true);
      }}><AudioOutlined aria-hidden="true" /> Voice mode</button>
    </div>
    {voice && message && <p role="status">{message}</p>}
  </div>;
}
