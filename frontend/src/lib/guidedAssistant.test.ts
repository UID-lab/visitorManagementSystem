import { describe, expect, it } from 'vitest';
import { answerGuideQuestion, guidesForRoles, rolesForAccess } from './guidedAssistant';
describe('role-aware local module assistant', () => {
  it('filters module guides by the logged-in permission scope', () => {
    expect(guidesForRoles(rolesForAccess(['checkin.execute'], false)).map(guide => guide.id)).toContain('gate-checkin');
    expect(guidesForRoles(rolesForAccess(['checkin.execute'], false)).map(guide => guide.id)).not.toContain('employees');
  });
  it('returns a clear denial when a topic is outside the role', () => {
    const answer = answerGuideQuestion('How do I bulk import employees?', rolesForAccess(['visit.walk_in'], false));
    expect('unavailable' in answer && answer.message).toContain('outside');
  });
  it('answers from local indexed guide content', () => {
    const answer = answerGuideQuestion('How do I scan a visitor QR at the gate?', ['SECURITY']);
    expect('answer' in answer && answer.answer).toContain('Scan or enter');
  });
  it('gives Super Admin the full module index', () => {
    expect(guidesForRoles(rolesForAccess([], true))).toHaveLength(8);
  });
});
