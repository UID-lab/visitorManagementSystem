import { describe, expect, it } from 'vitest';
import { chooseVoice, createTourSteps, recognitionConstructor } from './voiceWalkthrough';
describe('browser-native walkthrough helpers', () => {
  it('selects an English voice and safely falls back when voices are absent', () => {
    expect(chooseVoice([{ lang: 'hi-IN' }, { lang: 'en-IN' }])?.lang).toBe('en-IN');
    expect(chooseVoice([])).toBeUndefined();
  });
  it('supports standard and webkit speech recognition constructors', () => {
    class NativeRecognition { }
    expect(recognitionConstructor({ SpeechRecognition: NativeRecognition as never })).toBe(NativeRecognition);
    expect(recognitionConstructor({ webkitSpeechRecognition: NativeRecognition as never })).toBe(NativeRecognition);
    expect(recognitionConstructor({})).toBeUndefined();
  });
  it('defines the requested guided tour routes and steps', () => {
    expect(createTourSteps('/host/pre-register').map(step => step.title)).toEqual(['Visitor Type', 'Super Admin host and approver bypass', 'Group roster', 'Gadgets']);
    expect(createTourSteps('/reception/walk-in')).toHaveLength(3);
    expect(createTourSteps('/security/checkin')).toHaveLength(3);
  });
});
