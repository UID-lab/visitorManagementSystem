import { describe, expect, it } from 'vitest';
import { spokenPhone } from './phoneSpeech';

describe('spoken phone input', () => {
  it('joins every final segment of a number', () => {
    expect(spokenPhone(['987', '654', '3210'])).toBe('9876543210');
  });

  it('accepts digit words, repeated digits and an international prefix', () => {
    expect(spokenPhone(['plus nine one', 'nine eight seven six five', 'double four three two oh'])).toBe('+919876544320');
  });
});
