import { describe, expect, it } from 'vitest';
import { bestTranscript } from './dictationTranscript';
import { spokenEmail } from './emailSpeech';
import { spokenPhone } from './phoneSpeech';

const segment = (...choices: string[]) => choices.map(transcript => ({ transcript }));

describe('dictation candidates', () => {
  it('keeps the preferred browser transcript for free text', () => {
    expect(bestTranscript([segment('Anthony Stanley', 'An on the Stanley')], parts => parts.join(' '), Boolean))
      .toEqual({ raw: 'Anthony Stanley', value: 'Anthony Stanley' });
  });

  it('combines alternatives across segments to complete the email', () => {
    const results = [segment('Anthony is', 'Anthony at'), segment('example thought com', 'example dot com')];
    expect(bestTranscript(results, parts => spokenEmail(parts) ?? '', Boolean))
      .toEqual({ raw: 'Anthony is example thought com', value: 'anthony@example.com' });
  });

  it('validates complete phone candidates without submitting partial numbers', () => {
    const accepts = (value: string) => /^\d{10}$/.test(value);
    expect(bestTranscript([segment('nine eight seven six')], spokenPhone, accepts).value).toBe('');
    expect(bestTranscript([segment('nine eight seven six'), segment('five four three two one', 'five four three two one zero')], spokenPhone, accepts).value)
      .toBe('9876543210');
  });
});
