import { describe, expect, it } from 'vitest';
import { spokenEmail, visitorEmail } from './emailSpeech';

describe('visitor email dictation', () => {
  it.each([
    [['Priya underscore Rao plus sign guest', 'at the rate', 'HATSOFF dot co', 'dot in'], 'priya_rao+guest@hatsoff.co.in'],
    [['A B C dash 12 at example full stop org.'], 'abc-12@example.org'],
    [['My email address is: J A Y at the rate example dot com'], 'jay@example.com'],
    [['AT@EXAMPLE.COM.'], 'at@example.com'],
    [['DOE dot', 'Name at example period test'], 'doe.name@example.test'],
  ])('normalizes all recognized segments', (parts, expected) => {
    expect(spokenEmail(parts)).toBe(expected);
  });

  it.each(['', 'person at', 'person@example', 'person at example dot', 'person at at example dot com', 'first dot dot last at example dot com'])('rejects incomplete or invalid addresses', (text) => {
    expect(spokenEmail([text])).toBeUndefined();
    expect(visitorEmail.safeParse(text).success).toBe(false);
  });
});
