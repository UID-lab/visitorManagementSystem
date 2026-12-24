import { describe, expect, it } from 'vitest';
import { visibleDecisionComment } from './ApprovalHistory';

describe('approval history decision comments', () => {
  it('hides a visit reference token line without changing the decision note', () => {
    const comment = ['Approved after checking the visitor details.', 'Visit reference 663ca5ae-c962-40c6-b497-b00e4e8b2d94 and approve reference'].join('\n');
    expect(visibleDecisionComment(comment)).toBe('Approved after checking the visitor details.');
  });

  it('preserves ordinary comments and handles missing comments', () => {
    expect(visibleDecisionComment('Reviewed and approved')).toBe('Reviewed and approved');
    expect(visibleDecisionComment(null)).toBe('');
  });
});
