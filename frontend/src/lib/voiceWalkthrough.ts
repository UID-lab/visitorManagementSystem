export interface TourStep { title: string; description: string; route: string; narration: string; }
export interface LocalRecognition {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  processLocally?: boolean;
  start(): void; stop(): void; abort(): void;
}
export type RecognitionConstructor = new () => LocalRecognition;
export function recognitionConstructor(scope: { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }): RecognitionConstructor | undefined {
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}
export function enableOnDeviceRecognition(recognition: LocalRecognition): boolean {
  if (!('processLocally' in recognition)) return false;
  try { recognition.processLocally = true; return recognition.processLocally === true; } catch { return false; }
}
export function recognitionErrorMessage(error?: string): string {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed': return 'Microphone permission or speech service access was denied. Allow microphone access in browser site settings, then try again.';
    case 'audio-capture': return 'No microphone was detected. Connect or enable a microphone, then try again.';
    case 'no-speech': return 'No speech was detected. Move closer to the microphone and try again.';
    case 'network': return 'The on-device speech recognition service is unavailable. Check the browser language pack or use the text assistant.';
    case 'language-not-supported': return 'The on-device English language pack is unavailable in this browser. Install its speech pack or use the text assistant.';
    case 'aborted': return 'Voice listening was stopped.';
    default: return 'Voice recognition encountered an error. Check microphone access or use the text assistant.';
  }
}
export async function requestMicrophonePermission(mediaDevices?: { getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream> }): Promise<'granted' | 'denied' | 'unsupported'> {
  const devices = mediaDevices ?? (typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined);
  if (!devices?.getUserMedia) return 'unsupported';
  try {
    const stream = await devices.getUserMedia({ audio: true, video: false });
    stream.getTracks().forEach(track => track.stop());
    return 'granted';
  } catch {
    return 'denied';
  }
}
export function chooseVoice<T extends { lang: string; default?: boolean }>(voices: T[], language = 'en-IN'): T | undefined {
  return voices.find(voice => voice.lang.toLowerCase() === language.toLowerCase()) ??
    voices.find(voice => voice.lang.toLowerCase().startsWith('en')) ?? voices.find(voice => voice.default) ?? voices[0];
}
export function createTourSteps(route: string): TourStep[] {
  if (route === '/host/pre-register') return [
    { title: 'Visitor Type', description: 'Choose Pilot, Contractor, Family, Auditor, Govt Delegate or General.', route, narration: 'Choose the visitor type before completing the visitor profile.' },
    { title: 'Super Admin host and approver bypass', description: 'Super Admin registrations use the configured bypass and do not require selecting a host or approver.', route, narration: 'Super Admin registrations use the configured host and approver bypass.' },
    { title: 'Group roster', description: 'Add companions to register multiple visitors in one visit.', route, narration: 'Add each companion to the group roster.' },
    { title: 'Gadgets', description: 'Declare laptops, tablets or other equipment for the visit.', route, narration: 'Declare any gadgets that visitors will bring.' },
  ];
  if (route === '/reception/walk-in') return [
    { title: 'Visitor Type dropdown', description: 'Choose Pilot, Contractor, Family, Auditor, Govt Delegate or General.', route, narration: 'Select the visitor type from the dropdown.' },
    { title: 'Nationality', description: 'Choose Indian National or Foreign National and provide the corresponding phone details.', route, narration: 'Choose Indian or foreign nationality.' },
    { title: 'Identity capture', description: 'Capture the visitor face photo and Government ID before submitting.', route, narration: 'Capture a clear face photo and Government ID.' },
  ];
  if (route === '/security/checkin') return [
    { title: 'Scanned record', description: 'Scan the QR pass and confirm the displayed visitor record.', route, narration: 'Scan the visitor pass and verify the record.' },
    { title: 'Required Face and ID captures', description: 'Capture both required identity images for the arriving visitor.', route, narration: 'Capture the required face photo and Government ID.' },
    { title: 'Optional gadget photo', description: 'Use Add Gadget Photo when the visitor brings equipment that needs to be recorded.', route, narration: 'Optionally add a photo of declared gadgets.' },
  ];
  return [];
}
export function speakLocally(text: string, enabled: boolean): boolean {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return false;
  const synthesis = window.speechSynthesis;
  synthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  let spoken = false;
  const speak = () => {
    if (spoken) return;
    spoken = true;
    const voices = synthesis.getVoices();
    const voice = chooseVoice(voices, 'en-IN');
    if (voice) utterance.voice = voice;
    synthesis.speak(utterance);
  };
  if (synthesis.getVoices().length) speak();
  else {
    const onVoices = () => { synthesis.removeEventListener('voiceschanged', onVoices); speak(); };
    synthesis.addEventListener('voiceschanged', onVoices, { once: true });
    window.setTimeout(() => { synthesis.removeEventListener('voiceschanged', onVoices); speak(); }, 900);
  }
  return true;
}
export function stopLocalSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}
