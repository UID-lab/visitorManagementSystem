import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AudioOutlined, EditOutlined } from '@ant-design/icons';
import { spokenEmail } from '../lib/emailSpeech';
import { spokenPhone } from '../lib/phoneSpeech';

import { bestTranscript, type SpeechSegment } from '../lib/dictationTranscript';
type Recognition = {
  lang: string; processLocally?: boolean; continuous?: boolean; interimResults?: boolean; maxAlternatives?: number;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((event: { results: ArrayLike<SpeechSegment> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onspeechstart: (() => void) | null;
};
type SpeechEngine = {
  new (): Recognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
};
const language = 'en-IN';
export type DictationTarget = { id: string; label: string; apply: (text: string) => void; acceptsPhone?: (number: string) => boolean; acceptsEmail?: boolean };
const Dictation = createContext<{
  voice: boolean; activeId?: string; message: string; transcript: string; candidate: string;
  type: () => void; confirm: () => void; start: (id: string) => void;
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
  const [transcript, setTranscript] = useState('');
  const [candidate, setCandidate] = useState('');
  const confirmCapture = useRef<() => void>();
  const session = useRef<Recognition>();
  const generation = useRef(0);
  const silenceTimer = useRef<number>();

  function stop() {
    generation.current++;
    window.clearTimeout(silenceTimer.current);
    const current = session.current;
    session.current = undefined;
    confirmCapture.current = undefined;
    if (current) {
      current.onend = current.onerror = current.onresult = current.onspeechstart = current.onstart = current.onaudiostart = null;
      current.abort();
    }
    setMessage('');
    setTranscript('');
    setCandidate('');
  }
  const activeStop = useRef(stop);
  useEffect(() => () => {
    if (stopActive === activeStop.current) stopActive = undefined;
    activeStop.current();
  }, []);

  const localReady = useRef(false);
  useEffect(() => {
    let mounted = true;
    localReady.current = false;
    void Promise.resolve().then(() => engine?.available?.({ langs: [language], processLocally: true })).then(status => {
      if (mounted) localReady.current = status === 'available';
    }, () => undefined);
    return () => { mounted = false; };
  }, [engine]);

  function listen(id: string, preferLocal = localReady.current, retry = true, lang = language) {
    const target = latest.current.find(field => field.id === id);
    if (!target) return;
    stopActive?.();
    stopActive = activeStop.current;
    const attempt = ++generation.current;
    setActiveId(id);
    const field = document.getElementById(id);
    field?.focus();
    if (!engine) {
      setMessage('Dictation is unavailable in this browser. You can continue typing.');
      return;
    }
    const recognition = new engine();
    recognition.lang = lang;
    if ('processLocally' in recognition) recognition.processLocally = preferLocal;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 4;
    session.current = recognition;
    let captured = '';
    let heard = false;
    let ended = false;
    let started = false;
    const current = () => attempt === generation.current && !ended;
    const acceptable = (value: string) => {
      if (!value) return false;
      if (target.acceptsPhone) return target.acceptsPhone(value);
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        const minLength = field.minLength;
        if (minLength > 0 && value.length < minLength) return false;
        if (field.maxLength > 0 && value.length > field.maxLength) return false;
      }
      return true;
    };
    const normalize = (parts: string[]) => target.acceptsEmail ? spokenEmail(parts) ?? ''
      : target.acceptsPhone ? spokenPhone(parts) : parts.join(' ').trim();

    function advance() {
      const index = latest.current.findIndex(field => field.id === id);
      if (index < 0) return;
      const next = latest.current.slice(index + 1).find(field => document.getElementById(field.id));
      if (next) silenceTimer.current = window.setTimeout(() => { if (attempt === generation.current) listen(next.id); }, 650);
    }

    function finish(error?: string) {
      if (!current()) return;
      ended = true;
      window.clearTimeout(silenceTimer.current);
      session.current = undefined;
      confirmCapture.current = undefined;
      setCandidate('');
      const value = captured;
      if (!value && error && retry && ((preferLocal && ['network', 'language-not-supported', 'service-not-allowed'].includes(error))
        || (!preferLocal && error === 'network' && localReady.current))) {
        recognition.abort();
        listen(id, !preferLocal, false);
        return;
      }
      if (!value && error === 'language-not-supported' && lang !== 'en-US') {
        recognition.abort();
        listen(id, false, false, 'en-US');
        return;
      }
      if (value) {
        latest.current.find(field => field.id === id)?.apply(value);
        setMessage('Captured.');
        advance();
      } else if (error && error !== 'no-speech') {
        setMessage(['not-allowed', 'service-not-allowed', 'audio-capture'].includes(error)
          ? 'Microphone unavailable. Allow access, check the input device, then click this field to retry.'
          : 'Speech recognition stopped. Click this field to retry or switch to Type mode.');
      } else if (heard) {
        setMessage('The value was incomplete. Click this field to say the whole value again.');
      } else if (started || error === 'no-speech') {
        setMessage('No speech heard. Moving to the next field…');
        advance();
      } else {
        setMessage('The microphone did not start. Click this field to retry.');
      }
    }

    function deadline(ms: number) {
      window.clearTimeout(silenceTimer.current);
      silenceTimer.current = window.setTimeout(() => {
        if (!current()) return;
        if (!started && !heard) {
          finish('start-timeout');
          recognition.abort();
          return;
        }
        silenceTimer.current = window.setTimeout(() => {
          if (!current()) return;
          finish();
          recognition.abort();
        }, 1600);
        try { recognition.stop(); } catch { finish(); }
      }, ms);
    }

    const listening = () => {
      if (!current()) return;
      started = true;
      setMessage(`Listening for ${target.label.toLowerCase()}…`);
      deadline(7800);
    };
    recognition.onstart = recognition.onaudiostart = listening;
    recognition.onspeechstart = () => { if (current()) { started = true; deadline(8000); } };
    recognition.onresult = event => {
      if (!current()) return;
      started = true;
      const segments = Array.from(event.results);
      const { raw, value } = bestTranscript(segments, normalize, acceptable);
      heard ||= Boolean(raw);
      captured = value;
      setTranscript(raw);
      setCandidate(value);
      const finalized = segments.every(segment => segment.isFinal !== false);
      deadline(value && finalized ? target.acceptsEmail || target.acceptsPhone ? 2800 : 2100 : 6500);
    };
    confirmCapture.current = () => {
      if (!current() || !captured) return;
      finish();
      recognition.abort();
    };
    recognition.onerror = ({ error }) => finish(error);
    recognition.onend = () => finish();
    setMessage(`Opening microphone for ${target.label.toLowerCase()}…`);
    deadline(14000);
    try { recognition.start(); } catch { finish('start-failed'); }
  }

  useEffect(() => {
    if (!voice) return;
    const click = (event: MouseEvent) => {
      const id = (event.target as HTMLElement | null)?.id;
      if (id && latest.current.some(field => field.id === id)) listen(id);
    };
    document.addEventListener('click', click);
    return () => document.removeEventListener('click', click);
  }, [voice]);

  return <Dictation.Provider value={{ voice, activeId, message, transcript, candidate, confirm: () => confirmCapture.current?.(), type: () => { stop(); setVoice(false); },
    start: id => { setVoice(true); listen(id); } }}>{children}</Dictation.Provider>;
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
    {mode.voice && mode.message && fields.some(field => field.id === mode.activeId) && <>
      <p role="status">{mode.message}</p>
      {mode.transcript && <p className="muted">Heard: {mode.transcript}</p>}
      {mode.candidate && <button type="button" className="button button--secondary" onClick={mode.confirm}>
        Use spoken value: {mode.candidate}
      </button>}
    </>}
  </div>;
}
