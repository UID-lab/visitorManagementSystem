import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CloseOutlined, SendOutlined } from '@ant-design/icons';
import { useWorkspace } from '../lib/workspace';
import { answerGuideQuestion, guidesForRoles, rolesForAccess, type GuideContext } from '../lib/guidedAssistant';
import { createTourSteps, recognitionConstructor, enableOnDeviceRecognition, recognitionErrorMessage, requestMicrophonePermission, speakLocally, stopLocalSpeech, type LocalRecognition, type RecognitionConstructor } from '../lib/voiceWalkthrough';
export function WorkspaceAssistant() {
  const access = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const roles = useMemo(() => rolesForAccess(access.data?.permissions ?? [], access.data?.isSuperAdmin ?? false), [access.data]);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('Hello! Ask me how to use a module. I answer from the built-in workspace guide.');
  const [context, setContext] = useState<GuideContext>();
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
  const respond = (text: string) => {
    const result = answerGuideQuestion(text, roles, context);
    setAnswer('answer' in result ? result.answer : result.message);
    setContext('context' in result ? result.context : undefined);
  };
  const ask = () => {
    if (!question.trim()) return;
    respond(question);
    setQuestion('');
  };
  const startTour = () => {
    const tourSteps = createTourSteps(location.pathname);
    if (!tourSteps.length || !currentGuide) { setAnswer('There is no guided tour for this screen and role. Open Pre-registration, Walk-in registration or Gate operations to start a tour.'); setOpen(true); return; }
    setTour(true); setStep(0); setOpen(true);
    if (voice) speakLocally(tourSteps[0].narration, true);
  };
  const move = (delta: number) => {
    if (!steps.length) { setVoiceMessage('Start a guided tour before using Next or Previous voice commands.'); return; }
    const next = Math.max(0, Math.min(steps.length - 1, step + delta));
    setStep(next);
    if (voice && steps[next]) speakLocally(steps[next].narration, true);
  };
  const exitTour = () => { setTour(false); setStep(0); stopLocalSpeech(); recognitionRef.current?.stop(); recognitionRef.current = null; setMic(false); };
  const jumpTo = (route: string) => {
    if (guides.some(guide => guide.route === route)) { navigate(route); setVoiceMessage('Opened the requested module.'); }
    else setVoiceMessage('That screen is not available to your current role.');
  };
  const handleTranscript = (raw: string) => {
    const command = raw.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
    if (/^(next|next step|forward)$/.test(command)) { move(1); return; }
    if (/^(previous|previous step|back|go back)$/.test(command)) { move(-1); return; }
    if (/^(repeat|again|repeat that)$/.test(command)) {
      if (tour && steps[step]) speakLocally(steps[step].narration, voice);
      else speakLocally(answer, voice);
      return;
    }
    if (/^(stop|stop tour|exit tour)$/.test(command)) { exitTour(); setVoiceMessage('Tour and voice playback stopped.'); return; }
    if (/walk.?in/.test(command)) { jumpTo('/reception/walk-in'); return; }
    if (/pre.?register/.test(command)) { jumpTo('/host/pre-register'); return; }
    if (/gate|check.?in/.test(command)) { jumpTo('/security/checkin'); return; }
    // Spoken questions use the exact same local, role-filtered matcher as typed questions.
    respond(raw);
    setVoiceMessage('Voice question processed by the local guide.');
  };
  const toggleMic = async () => {
    if (mic) {
      recognitionRef.current?.stop(); recognitionRef.current = null; setMic(false); setVoiceMessage('Voice commands are off.'); return;
    }
    const scope = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const Constructor = recognitionConstructor(scope);
    if (!Constructor) { setVoiceMessage('Voice recognition is not supported in this browser. Use the text assistant or tour buttons.'); return; }
    setVoiceMessage('Requesting microphone access…');
    const permission = await requestMicrophonePermission();
    if (permission === 'unsupported') { setVoiceMessage('This browser does not expose microphone capture. Use the text assistant or tour buttons.'); return; }
    if (permission === 'denied') { setVoiceMessage('Microphone permission was denied. Allow microphone access in browser site settings, then try again.'); return; }
    try {
      const recognition = new Constructor();
      if (!enableOnDeviceRecognition(recognition)) {
        setVoiceMessage('This browser does not expose on-device speech recognition. Voice input is disabled to keep visitor information in the browser. Use the text assistant or tour controls.');
        return;
      }
      recognitionRef.current = recognition;
      recognition.lang = 'en-IN';
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.onstart = () => { setMic(true); setVoiceMessage('Listening. Speak a question or a tour command.'); };
      recognition.onresult = event => {
        const transcript = String(event.results?.[0]?.[0]?.transcript ?? '').trim();
        if (transcript) handleTranscript(transcript);
        else setVoiceMessage('No speech was detected. Try again.');
      };
      recognition.onerror = event => {
        recognitionRef.current = null;
        setMic(false);
        setVoiceMessage(recognitionErrorMessage(event.error));
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        setMic(false);
      };
      recognition.start();
      setMic(true);
      setVoiceMessage('Microphone ready. Listening for one question or command.');
    } catch {
      recognitionRef.current = null;
      setMic(false);
      setVoiceMessage('Could not start microphone recognition. Check browser microphone permissions and try again.');
    }
  };
  return <div className="workspace-assistant">
    {open && <section className="assistant-panel" aria-label="HATSOFF guided assistant">
      <header><strong>HATSOFF Guide</strong><button type="button" aria-label="Close assistant" onClick={() => { setOpen(false); exitTour(); }}><CloseOutlined /></button></header>
      <p className="assistant-answer">{answer}</p>
      <div className="assistant-actions"><button type="button" onClick={startTour}>Start Tour</button><button type="button" onClick={() => { setVoice(v => !v); if (voice) stopLocalSpeech(); }}>Voice {voice ? 'On' : 'Off'}</button><button type="button" onClick={() => void toggleMic()}>{mic ? 'Stop Mic' : 'Ask by voice'}</button></div>
      {voiceMessage && <small role="status">{voiceMessage}</small>}
      {tour && current && <div className="assistant-tour">
        <strong>{current.title}</strong><span>Step {step + 1} of {steps.length}</span><p>{current.description}</p>
        <div className="assistant-actions"><button type="button" disabled={step === 0} onClick={() => move(-1)}>Back</button><button type="button" onClick={() => step + 1 === steps.length ? exitTour() : move(1)}>{step + 1 === steps.length ? 'Finish' : 'Next'}</button><button type="button" onClick={exitTour}>Exit</button><button type="button" onClick={() => speakLocally(current.narration, true)}>Replay</button><button type="button" onClick={stopLocalSpeech}>Stop voice</button></div>
      </div>}
      <section className="assistant-questions" aria-labelledby="assistant-guide-heading">
        <h3 id="assistant-guide-heading">Guide & common questions</h3>
        <p>Browse the modules available to your role. Open a module or expand its guide to see steps and field explanations.</p>
        {currentGuide && <div className="assistant-module-help">
          <h4>Help for this screen</h4>
          <div className="assistant-module-links">
            <button type="button" onClick={() => respond(`How do I use ${currentGuide.title}?`)}>Explain this module</button>
            <button type="button" onClick={() => respond(`What fields are on the ${currentGuide.title} form?`)}>List required and optional fields</button>
          </div>
        </div>}
        <h4>Browse available modules</h4>
        <nav className="assistant-module-links" aria-label="Open an available module">{guides.map(guide => <button type="button" key={guide.id} onClick={() => { respond(`How do I use ${guide.title}?`); jumpTo(guide.route); }}>How do I use {guide.title}?</button>)}</nav>
        {guides.some(guide => guide.id === 'gate-checkin') && <div className="assistant-quick-questions">
          <h4>Gate Operations quick answers</h4>
          <div className="assistant-module-links" aria-label="Common gadget questions">
            {['Are gadgets required at check-in?', 'How do I add multiple gadgets?', 'Can I take gadget photos with my phone?', 'Where do gadget photos appear?'].map(item =>
              <button type="button" key={item} onClick={() => respond(item)}>{item}</button>)}
          </div>
        </div>}
        {guides.map(guide => <details key={guide.id}>
          <summary>How do I use {guide.title}?</summary>
          <button type="button" onClick={() => jumpTo(guide.route)}>Open {guide.title}</button>
          <p>{guide.summary}</p>
          {guide.fields.map(field => <details key={field.id}>
            <summary>What does {field.label} mean?</summary>
            <p>{field.instruction}</p>
            {field.options && <p>Options: {field.options.join(', ')}</p>}
            <button type="button" onClick={() => respond(`Explain the ${field.label} field in ${guide.title}.`)}>
              Ask about this field
            </button>
          </details>)}
        </details>)}
      </section>
      <form onSubmit={event => { event.preventDefault(); ask(); }} className="assistant-input"><input aria-label="Ask a module question" value={question} onChange={event => setQuestion(event.target.value)} placeholder="Ask about a module or field…" /><button type="submit" disabled={!question.trim()} aria-label="Send question"><SendOutlined /></button></form>
    </section>}
    <button type="button" className="assistant-launcher" aria-label="Open HATSOFF helicopter assistant" onClick={() => { if (open) { recognitionRef.current?.stop(); recognitionRef.current = null; setMic(false); } setOpen(value => !value); }}>
      <svg className="assistant-helicopter-icon" viewBox="0 0 96 64" role="img" aria-label="Helicopter">
        <g fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 35h39c5 0 9 3 12 7H27c-7 0-11-2-12-7Z" />
          <path d="M27 35c2-9 8-15 18-15h7c7 0 12 5 14 15Z" />
          <path d="M41 21v13M49 21v13M65 37l18-10 5 2-14 13" />
          <path d="M84 23v18M78 32h12" />
          <path d="M30 44l-5 8M60 44l5 8M21 52h51" />
          <path d="M45 19V13" /><path d="M23 13h45" className="assistant-rotor" />
          <path d="M45 13h-5" />
        </g>
      </svg>
      <span>Guide</span>
    </button>
  </div>;
}
