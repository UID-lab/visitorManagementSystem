import { useEffect, useId, useRef, useState } from 'react';
import { AudioOutlined, EditOutlined } from '@ant-design/icons';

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
type Target = { label: string; apply: (text: string) => void };

export function LocalDictation({ targets, label }: { targets: Target[]; label: string }) {
  const fieldId = useId();
  const engine = (window as Window & { SpeechRecognition?: LocalEngine }).SpeechRecognition;
  const [voice, setVoice] = useState(false);
  const [target, setTarget] = useState(0);
  const [active, setActive] = useState(false);
  const [needsPack, setNeedsPack] = useState(false);
  const [message, setMessage] = useState('');
  const session = useRef<Recognition>();
  const generation = useRef(0);
  const supported = Boolean(engine?.available && engine?.install);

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

  async function listen() {
    if (!engine?.available) return;
    const attempt = ++generation.current;
    setActive(true);
    setMessage('Checking offline dictation…');
    try {
      const availability = await engine.available(options);
      if (attempt !== generation.current) return;
      if (availability !== 'available') {
        setNeedsPack(availability === 'downloadable' || availability === 'downloading');
        setMessage(availability === 'unavailable' ? 'Local English (India) dictation is unavailable. You can still type.' : 'Install the browser’s English (India) language pack to continue.');
        setActive(false);
        return;
      }
      const recognition = new engine();
      if (!('processLocally' in recognition)) throw new Error('Local recognition unavailable');
      recognition.lang = language;
      recognition.processLocally = true;
      if (recognition.processLocally !== true) throw new Error('Local recognition unavailable');
      session.current = recognition;
      recognition.onresult = event => {
        const transcript = event.results[0]?.[0]?.transcript.trim();
        if (transcript && attempt === generation.current) {
          targets[target]?.apply(transcript);
          setMessage('Text added. Review it before submitting.');
        }
      };
      recognition.onerror = event => setMessage(event.error === 'not-allowed'
        ? 'Allow microphone access or continue typing.' : 'Speech could not be recognized. Try again or continue typing.');
      recognition.onend = () => { setActive(false); session.current = undefined; };
      recognition.start();
      setMessage('Listening locally…');
    } catch {
      if (attempt !== generation.current) return;
      stop();
      setActive(false);
      setMessage('Could not start local dictation. You can still type.');
    }
  }

  async function install() {
    if (!engine?.install) return;
    const attempt = ++generation.current;
    setActive(true);
    setMessage('Downloading the browser language pack. Audio stays on this device.');
    try {
      const installed = await engine.install(options);
      if (attempt !== generation.current) return;
      setNeedsPack(!installed);
      setMessage(installed ? 'Language pack installed. Select Start dictation.' : 'Language pack installation did not finish.');
    } catch {
      if (attempt === generation.current) setMessage('Language pack could not be installed. You can still type.');
    } finally {
      if (attempt === generation.current) setActive(false);
    }
  }

  return <div className="local-dictation">
    <div className="booking-segments" role="group" aria-label={label}>
      <button type="button" aria-pressed={!voice} onClick={() => { stop(); setVoice(false); setActive(false); setMessage(''); }}><EditOutlined /> Type mode</button>
      <button type="button" aria-pressed={voice} onClick={() => setVoice(true)}><AudioOutlined /> Voice mode</button>
    </div>
    {voice && (!supported ? <p role="status">This browser does not support on-device dictation. Type in the same fields to continue.</p> :
      <div className="local-dictation__controls">
        <label htmlFor={fieldId}>Dictate into</label>
        <select id={fieldId} value={target} onChange={event => setTarget(Number(event.target.value))} disabled={active}>
          {targets.map((field, index) => <option key={field.label} value={index}>{field.label}</option>)}
        </select>
        <button type="button" className="button button--secondary" onClick={active
          ? () => { stop(); setActive(false); setMessage('Dictation stopped.'); }
          : needsPack ? install : listen}>
          {active ? 'Stop' : needsPack ? 'Install language pack' : 'Start dictation'}
        </button>
        <p role="status">{message || 'English (India). Speech is processed on this device.'}</p>
      </div>)}
  </div>;
}
