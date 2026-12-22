import { describe, expect, it } from 'vitest';
import { chooseVoice, createTourSteps, recognitionConstructor, enableOnDeviceRecognition, recognitionErrorMessage, requestMicrophonePermission } from './voiceWalkthrough';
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


describe('microphone capture and recognition fallback', () => {
  it('requests microphone access and releases the permission stream before recognition starts', async () => {
    let stopped = false;
    const mediaDevices = { getUserMedia: async () => ({
      getTracks: () => [{ stop: () => { stopped = true; } }],
    } as unknown as MediaStream) };
    await expect(requestMicrophonePermission(mediaDevices)).resolves.toBe('granted');
    expect(stopped).toBe(true);
  });
  it('reports denied and unsupported microphone capture without throwing', async () => {
    await expect(requestMicrophonePermission({ getUserMedia: async () => { throw new Error('denied'); } })).resolves.toBe('denied');
    await expect(requestMicrophonePermission({} as never)).resolves.toBe('unsupported');
  });
  it('provides specific messages for common recognition failures', () => {
    expect(recognitionErrorMessage('not-allowed')).toContain('permission');
    expect(recognitionErrorMessage('audio-capture')).toContain('microphone');
    expect(recognitionErrorMessage('no-speech')).toContain('No speech');
    expect(recognitionErrorMessage('network')).toContain('unavailable');
  });
});


it('enables on-device recognition and rejects engines that cannot guarantee local processing', () => {
  const localEngine = { processLocally: false };
  expect(enableOnDeviceRecognition(localEngine as never)).toBe(true);
  expect(localEngine.processLocally).toBe(true);
  expect(enableOnDeviceRecognition({} as never)).toBe(false);
});
