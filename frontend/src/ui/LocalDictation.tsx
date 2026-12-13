import { useEffect, useRef, useState } from 'react';
import { AudioOutlined, EditOutlined } from '@ant-design/icons';
import { spokenEmail } from '../lib/emailSpeech';
import { spokenPhone } from '../lib/phoneSpeech';

type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal?: boolean };
type Recognition = {
  lang: string; continuous?: boolean; interimResults?: boolean; maxAlternatives?: number;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
};
type SpeechEngine = new () => Recognition;
const language = 'en-IN';
type Target = { id: string; label: string; apply: (text: string) => void; acceptsPhone?: (number: string) => boolean; acceptsEmail?: boolean };
let stopActive: (() => void) | undefined;

export function LocalDictation({ targets, label }: { targets: Target[]; label: string }) {
  const latest = useRef(targets);
  latest.current = targets;
  const speech = window as Window & { SpeechRecognition?: SpeechEngine; webkitSpeechRecognition?: SpeechEngine };
  const engine = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
  const [voice, setVoice] = useState(false);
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

  function listen(id: string, advance: boolean) {
    const target = latest.current.find(field => field.id === id);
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
