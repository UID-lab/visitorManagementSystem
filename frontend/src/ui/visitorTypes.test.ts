import { describe, expect, it } from 'vitest';
import { visitorTypes } from './Controls';

describe('visitor type options', () => {
  it('exposes exactly the six supported visitor types', () => {
    expect(visitorTypes.map(option => option.value)).toEqual([
      'Pilot', 'Contractor', 'Family', 'Auditor', 'Govt Delegate', 'General',
    ]);
  });
});
