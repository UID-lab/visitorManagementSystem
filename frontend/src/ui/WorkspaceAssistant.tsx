import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CloseOutlined, SendOutlined } from '@ant-design/icons';
import { useWorkspace } from '../lib/workspace';
import { answerGuideQuestion, guidesForRoles, rolesForAccess } from '../lib/guidedAssistant';
import { createTourSteps, recognitionConstructor, speakLocally, stopLocalSpeech, type LocalRecognition } from '../lib/voiceWalkthrough';
export function WorkspaceAssistant() {
  const access = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const roles = useMemo(() => rolesForAccess(access.data?.permissions ?? [], access.data?.isSuperAdmin ?? false), [access.data]);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('Hello! Ask me how to use a module. I answer from the built-in workspace guide.');
  const [tour, setTour] = useState(false);
  const [step, setStep] = useState(0);
  const [voice, setVoice] = useState(false);
  const [mic, setMic] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState('');
  const recognitionRef = useRef<LocalRecognition | null>(null);
  useEffect(() => {
    const openAssistant = () => setOpen(true);
    window.addEventListener('hatsoff-assistant-open', openAssistant);
    return () => { window.removeEventListener('hatsoff-assistant-open', openAssistant); recognitionRef.current?.abort(); stopLocalSpeech(); };
  }, []);
  const guides = guidesForRoles(roles);
  const currentGuide = guides.find(guide => guide.route === location.pathname);
  const steps = tour ? createTourSteps(location.pathname) : [];
  const current = steps[step];
  const ask = () => {
    const result = answerGuideQuestion(question, roles);
    setAnswer('answer' in result ? result.answer : result.message);
    setQuestion('');
  };
  const startTour = () => {
    const tourSteps = createTourSteps(location.pathname);
    if (!tourSteps.length || !currentGuide) { setAnswer('There is no guided tour for this screen and role. Open Pre-registration, Walk-in registration or Gate operations to start a tour.'); setOpen(true); return; }
    setTour(true); setStep(0); setOpen(true);
    if (voice) speakLocally(tourSteps[0].narration, true);
  };
  const move = (delta: number) => {
    const next = Math.max(0, Math.min(steps.length - 1, step + delta));
    setStep(next);
    if (voice && steps[next]) speakLocally(steps[next].narration, true);
  };
  const exitTour = () => { setTour(false); setStep(0); stopLocalSpeech(); recognitionRef.current?.stop(); recognitionRef.current = null; setMic(false); };
  const jumpTo = (route: string) => {
    if (guides.some(guide => guide.route === route)) navigate(route);
    else setVoiceMessage('That screen is not available to your current role.');
  };
  const toggleMic = () => {
    if (mic) { recognitionRef.current?.stop(); recognitionRef.current = null; setMic(false); setVoiceMessage('Voice commands are off.'); return; }
    const scope = window as Window & { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any };
    const Constructor = recognitionConstructor(scope);
    if (!Constructor) { setVoiceMessage('Voice commands are not supported in this browser. Use the on-screen tour controls.'); return; }
    try {
      const recognition = new Constructor();
      recognitionRef.current = recognition;
      recognition.lang = 'en-IN'; recognition.continuous = false; recognition.interimResults = false;
      recognition.onresult = event => {
        const command = String(event.results?.[0]?.[0]?.transcript ?? '').toLowerCase();
        if (/\b(next|forward)\b/.test(command)) move(1);
        else if (/\b(previous|back)\b/.test(command)) move(-1);
        else if (/\b(repeat|again)\b/.test(command) && steps[step]) speakLocally(steps[step].narration, voice);
        else if (/\bstop\b/.test(command)) exitTour();
        else if (/walk.?in/.test(command)) jumpTo('/reception/walk-in');
        else if (/pre.?register/.test(command)) jumpTo('/host/pre-register');
        else if (/gate|check.?in/.test(command)) jumpTo('/security/checkin');
      };
      recognition.onerror = event => { recognitionRef.current = null; setVoiceMessage(event.error === 'not-allowed' ? 'Microphone permission was denied. Enable it in browser site settings or use the buttons.' : 'Voice command was unavailable. Use the on-screen controls.'); setMic(false); };
      recognition.onend = () => { recognitionRef.current = null; setMic(false); };
      recognition.start(); setMic(true); setVoiceMessage('Listening for a local voice command.');
    } catch { setVoiceMessage('Could not start the microphone. Use the on-screen controls.'); setMic(false); }
  };
  return <div className="workspace-assistant">
    {open && <section className="assistant-panel" aria-label="HATSOFF guided assistant">
      <header><strong>HATSOFF Guide</strong><button type="button" aria-label="Close assistant" onClick={() => { setOpen(false); exitTour(); }}><CloseOutlined /></button></header>
      <p className="assistant-answer">{answer}</p>
      <div className="assistant-actions"><button type="button" onClick={startTour}>Start Tour</button><button type="button" onClick={() => { setVoice(v => !v); if (voice) stopLocalSpeech(); }}>Voice {voice ? 'On' : 'Off'}</button><button type="button" onClick={toggleMic}>Mic {mic ? 'On' : 'Off'}</button></div>
      {voiceMessage && <small role="status">{voiceMessage}</small>}
      {tour && current && <div className="assistant-tour">
        <strong>{current.title}</strong><span>Step {step + 1} of {steps.length}</span><p>{current.description}</p>
        <div className="assistant-actions"><button type="button" disabled={step === 0} onClick={() => move(-1)}>Back</button><button type="button" onClick={() => step + 1 === steps.length ? exitTour() : move(1)}>{step + 1 === steps.length ? 'Finish' : 'Next'}</button><button type="button" onClick={exitTour}>Exit</button><button type="button" onClick={() => speakLocally(current.narration, true)}>Replay</button><button type="button" onClick={stopLocalSpeech}>Stop voice</button></div>
      </div>}
      <form onSubmit={event => { event.preventDefault(); ask(); }} className="assistant-input"><input aria-label="Ask a module question" value={question} onChange={event => setQuestion(event.target.value)} placeholder="Ask about a module…" /><button type="submit" disabled={!question.trim()} aria-label="Send question"><SendOutlined /></button></form>
    </section>}
    <button type="button" className="assistant-launcher" aria-label="Open HATSOFF helicopter assistant" onClick={() => { if (open) { recognitionRef.current?.stop(); recognitionRef.current = null; setMic(false); } setOpen(value => !value); }}>
      <svg viewBox="0 0 64 64" role="img" aria-label="Helicopter"><path d="M12 36h31l8 7H22zM27 30h12l6 6H22zM30 30l3-8h4l-1 8M47 39l9 5-2 3-12-5M31 22h8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/><path d="M20 47h26" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/><path className="assistant-rotor" d="M22 18h28" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>
      <span>Guide</span>
    </button>
  </div>;
}
