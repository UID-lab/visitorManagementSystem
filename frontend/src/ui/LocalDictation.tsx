import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AudioOutlined, EditOutlined } from '@ant-design/icons';
import { spokenEmail } from '../lib/emailSpeech';
import { spokenPhone } from '../lib/phoneSpeech';

type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal?: boolean };
type Recognition = {
  lang: string; processLocally?: boolean; continuous?: boolean; interimResults?: boolean; maxAlternatives?: number;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
};
type SpeechEngine = {
  new (): Recognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
};
const language = 'en-IN';
export type DictationTarget = { id: string; label: string; apply: (text: string) => void; acceptsPhone?: (number: string) => boolean; acceptsEmail?: boolean };
const Dictation = createContext<{
  voice: boolean; activeId?: string; message: string;
  type: () => void; start: (id: string) => void;
} | null>(null);
let stopActive: (() => void) | undefined;

export function DictationFlow({ targets, children }: { targets: DictationTarget[]; children: ReactNode }) {
  const latest = useRef(targets);
  latest.current = targets;
  const speech = window as Window & { SpeechRecognition?: SpeechEngine; webkitSpeechRecognition?: SpeechEngine };
  const engine = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
  const [voice, setVoice] = useState(false);
  const [activeId, setActiveId] = useState<string>();
  const [message, setMessage] = useState('');
  const session = useRef<Recognition>();
  const generation = useRef(0);
  const silenceTimer = useRef<number>();

  function stop() {
    generation.current++;
    window.clearTimeout(silenceTimer.current);
    const current = session.current;
    session.current = undefined;
    if (current) {
      current.onend = current.onerror = current.onresult = current.onspeechstart = null;
      current.abort();
    }
    setMessage('');
  }
  const activeStop = useRef(stop);
  useEffect(() => () => {
    if (stopActive === activeStop.current) stopActive = undefined;
    activeStop.current();
  }, []);

  const localPack = useRef<Promise<boolean>>();
  async function listen(id: string, advance: boolean) {
    const target = latest.current.find(field => field.id === id);
    setActiveId(id);
    if (!target || !engine) {
      setMessage('Dictation is unavailable in this browser. You can continue typing.');
      return;
    }
    stopActive?.();
    stopActive = activeStop.current;
    const attempt = ++generation.current;
    document.getElementById(id)?.focus();
    try {
      const recognition = new engine();
      recognition.lang = language;
      if ('processLocally' in recognition && engine.available) {
        localPack.current ??= engine.available({ langs: [language], processLocally: true })
          .then(status => status === 'available', () => false);
        if (await localPack.current) recognition.processLocally = true;
      }
      if (attempt !== generation.current) return;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = target.acceptsPhone || target.acceptsEmail ? 3 : 1;
      session.current = recognition;
      let result = '';
      let failed = false;
      let heard = false;
      let ended = false;
      const normalize = (parts: string[]) => target.acceptsEmail ? spokenEmail(parts) ?? ''
        : target.acceptsPhone ? spokenPhone(parts) : parts.join(' ').trim();
      const acceptable = (value: string) => Boolean(value && (target.acceptsPhone?.(value) ?? true));
      const finish = () => {
        if (attempt !== generation.current || ended) return;
        ended = true;
        window.clearTimeout(silenceTimer.current);
        session.current = undefined;
        if (failed) return;
        if (acceptable(result)) latest.current.find(field => field.id === id)?.apply(result);
        setMessage(heard && !acceptable(result) ? 'No complete value was heard. Click the field to retry.' : '');
        if (!advance || (heard && !acceptable(result))) return;
        const index = latest.current.findIndex(field => field.id === id);
        const next = latest.current.slice(index + 1).find(field => document.getElementById(field.id));
        if (next) void listen(next.id, true);
      };
      const deadline = (ms: number) => {
        window.clearTimeout(silenceTimer.current);
        silenceTimer.current = window.setTimeout(() => {
          // Some implementations do not emit end after an initial silent turn.
          silenceTimer.current = window.setTimeout(() => {
            if (!ended) { recognition.abort(); finish(); }
          }, 700);
          recognition.stop();
        }, ms);
      };
      recognition.onspeechstart = () => { if (attempt === generation.current && !ended) deadline(6000); };
      recognition.onresult = event => {
        if (attempt !== generation.current || ended) return;
        const segments = Array.from(event.results);
        heard ||= segments.some(segment => Boolean(segment[0]?.transcript.trim()));
        const finals = segments.filter(segment => segment.isFinal !== false);
        const preferred = finals.map(segment => segment[0]?.transcript ?? '');
        const alternatives = [preferred, ...finals.flatMap((segment, index) =>
          Array.from(segment).slice(1).map(candidate => preferred.map((part, i) => i === index ? candidate.transcript : part)))];
        result = alternatives.map(normalize).find(acceptable) ?? '';
        deadline(result && finals.length === segments.length ? target.acceptsEmail ? 1550 : 1000 : 4500);
      };
      recognition.onerror = event => {
        if (attempt !== generation.current || ended || event.error === 'no-speech') return;
        failed = true;
        setMessage(event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Allow microphone access or continue typing.' : 'Could not hear the field. Click it to retry.');
      };
      recognition.onend = finish;
      setMessage(`Listening for ${target.label.toLowerCase()}…`);
      deadline(5000);
      recognition.start();
    } catch {
      if (attempt !== generation.current) return;
      stop();
      setMessage('Could not start dictation. Click the field to retry or continue typing.');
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

  return <Dictation.Provider value={{ voice, activeId, message, type: () => { stop(); setVoice(false); },
    start: id => { setVoice(true); void listen(id, true); } }}>{children}</Dictation.Provider>;
}

export function LocalDictation({ label, fields }: { label: string; fields: DictationTarget[] }) {
  const mode = useContext(Dictation);
  if (!mode) return null;
  return <div className="local-dictation">
    <div className="booking-segments" role="group" aria-label={label}>
      <button type="button" aria-pressed={!mode.voice} onClick={mode.type}><EditOutlined aria-hidden="true" /> Type mode</button>
      <button type="button" aria-pressed={mode.voice} onClick={() => { if (fields[0]) mode.start(fields[0].id); }}>
        <AudioOutlined aria-hidden="true" /> Voice mode
      </button>
    </div>
    {mode.voice && mode.message && fields.some(field => field.id === mode.activeId) && <p role="status">{mode.message}</p>}
  </div>;
}
