import { describe, expect, it } from 'vitest';
import { answerGuideQuestion, guidesForRoles, moduleGuides, rolesForAccess } from './guidedAssistant';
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
    expect('answer' in answer && answer.answer).toContain('Scan the visitor QR code');
  });
  it('gives Super Admin the full module index', () => {
    expect(guidesForRoles(rolesForAccess([], true))).toHaveLength(11);
  });
});


it('answers field-level questions from the form and validation index', () => {
  const answer = answerGuideQuestion('How should I fill the visit start time?', ['HOST']);
  expect('answer' in answer && answer.answer).toContain('24-hour HH:mm');
  expect('answer' in answer && answer.answer).toContain('Required field');
});

it('keeps field context for short follow-up questions', () => {
  const first = answerGuideQuestion('What is the visitor email field?', ['RECEPTION']);
  expect('context' in first && first.context.fieldId).toBe('email');
  if (!('context' in first)) throw new Error('Expected a guide context');
  const followUp = answerGuideQuestion('Is it required?', ['RECEPTION'], first.context);
  expect('answer' in followUp && followUp.answer).toContain('Required field');
  expect('answer' in followUp && followUp.answer).toContain('valid visitor email');
});

it('documents the actual employee import default role and field constraints', () => {
  const answer = answerGuideQuestion('What role is assigned in bulk employee import?', ['BRANCH_ADMIN']);
  expect('answer' in answer && answer.answer).toContain('Host role by default');
  const employeeId = answerGuideQuestion('What is the employee ID field limit?', ['BRANCH_ADMIN']);
  expect('answer' in employeeId && employeeId.answer).toContain('maximum 32 characters');
});


it('answers a field-only question without requiring the user to name its module', () => {
  const answer = answerGuideQuestion('How do I fill visitor email?', ['RECEPTION']);
  expect('answer' in answer && answer.answer).toContain('valid visitor email');
});
it('includes the Overview and emergency roll-call guides only for authorized roles', () => {
  expect(guidesForRoles(['SECURITY']).map(guide => guide.id)).toContain('emergency-rollcall');
  expect(guidesForRoles(['HOST']).map(guide => guide.id)).toContain('overview');
  expect(guidesForRoles(['HOST']).map(guide => guide.id)).not.toContain('emergency-rollcall');
});


it('lists required and optional fields when asked for a module form overview', () => {
  const answer = answerGuideQuestion('What fields are on the pre-registration form?', ['HOST']);
  expect('answer' in answer && answer.answer).toContain('Visitor full name (required)');
  expect('answer' in answer && answer.answer).toContain('Company (optional)');
  expect('answer' in answer && answer.answer).toContain('Meeting agenda (required)');
});

it('explains Visitor Type for every additional group visitor', () => {
  const preRegistration = answerGuideQuestion('What Visitor Type should I choose for each additional visitor?', ['HOST']);
  expect('answer' in preRegistration && preRegistration.answer).toContain('separately for every added visitor');
  expect('answer' in preRegistration && preRegistration.answer).toContain('General');
  const walkIn = answerGuideQuestion('What is the additional visitor type?', ['RECEPTION']);
  expect('answer' in walkIn && walkIn.answer).toContain('Visitor Type');
});

it('describes the scan-only gate workflow', () => {
  const answer = answerGuideQuestion('How do I scan a visitor QR at the gate?', ['SECURITY']);
  expect('answer' in answer && answer.answer).not.toContain('paste the QR token');
});


it('documents optional multi-gadget capture only in Gate Operations', () => {
  const hostGuide = guidesForRoles(['HOST']).find(guide => guide.id === 'pre-registration');
  const receptionGuide = guidesForRoles(['RECEPTION']).find(guide => guide.id === 'walk-in');
  expect(hostGuide?.fields.some(item => item.id === 'gadgets')).toBe(false);
  expect(receptionGuide?.fields.some(item => item.id === 'gadgets')).toBe(false);
  const hostAnswer = answerGuideQuestion('How do I add multiple gadgets?', ['HOST']);
  expect('answer' in hostAnswer && hostAnswer.answer).toContain('Do not enter gadgets here');
  const receptionAnswer = answerGuideQuestion('How do I add multiple gadgets?', ['RECEPTION']);
  expect('answer' in receptionAnswer && receptionAnswer.answer).toContain('Do not add gadgets in Walk-in registration');

  const gateGuide = guidesForRoles(['SECURITY']).find(guide => guide.id === 'gate-checkin');
  expect(gateGuide?.fields.find(item => item.id === 'gadgets')?.required).toBe(false);
  const answer = answerGuideQuestion('How do I add multiple gadgets?', ['SECURITY']);
  expect('answer' in answer && answer.answer).toContain('up to six devices for each visitor');
  expect('answer' in answer && answer.answer).toContain('Gadgets are optional');
  expect('answer' in answer && answer.answer).toContain('Visitor Directory');
});

it('answers whether gadget capture can be skipped at the gate', () => {
  const answer = answerGuideQuestion('Are gadgets required at check-in?', ['SECURITY']);
  expect('answer' in answer && answer.answer).toContain('Optional field');
  expect('answer' in answer && answer.answer).toContain('You can skip gadgets entirely');
});

it('exposes module navigation only for guides available to the current role', () => {
  const hostModules = guidesForRoles(['HOST']);
  const receptionModules = guidesForRoles(['RECEPTION']);
  expect(hostModules.find(guide => guide.id === 'pre-registration')?.route).toBe('/host/pre-register');
  expect(receptionModules.find(guide => guide.id === 'walk-in')?.route).toBe('/reception/walk-in');
  expect(hostModules.some(guide => guide.id === 'walk-in')).toBe(false);
});

it('explains every indexed form field, including filters and companion fields', () => {
  for (const guide of moduleGuides) {
    const ids = guide.fields.map(item => item.id);
    expect(new Set(ids).size, guide.id).toBe(ids.length);
    for (const item of guide.fields) {
      expect(item.instruction.length, guide.id + ':' + item.id).toBeGreaterThan(20);
      expect(item.keywords.length, guide.id + ':' + item.id).toBeGreaterThan(0);
    }
  }
  const byId = Object.fromEntries(moduleGuides.map(guide => [guide.id, guide.fields.map(item => item.id)]));
  expect(byId['pre-registration']).toEqual(expect.arrayContaining([
    'companionFullName', 'companionEmail', 'companionPhone', 'companionNationality', 'companionVisitorType',
  ]));
  expect(byId['gate-checkin']).toContain('division');
  expect(byId.employees).toEqual(expect.arrayContaining([
    'employeeSearch', 'branchFilter', 'roleFilter', 'statusFilter', 'targetBranch',
  ]));
  expect(byId.settings).toEqual(expect.arrayContaining([
    'position', 'syncHero', 'secondaryAccentColor',
  ]));
});
