import { describe, expect, it } from 'vitest';
import { groupEntryBlocked } from './groupApproval';

describe('group approval client check', () => {
  it.each(['HOST_THEN_APPROVER', 'APPROVER_ONLY'])(
    'blocks an unapproved %s group for both registration paths',
    approvalPolicy => {
      expect(groupEntryBlocked({
        companions: [{}], approvalPolicy, branchApproved: false, status: 'PENDING_APPROVAL',
      })).toBe(true);
    },
  );

  it('allows an approved group and a host-approved group with no approver step', () => {
    expect(groupEntryBlocked({
      companions: [{}], approvalPolicy: 'APPROVER_ONLY', branchApproved: true, status: 'APPROVED',
    })).toBe(false);
    expect(groupEntryBlocked({
      companions: [{}], approvalPolicy: 'HOST_ONLY', branchApproved: false, status: 'INVITED',
    })).toBe(false);
  });

  it('blocks a rejected group and does not block single visitors here', () => {
    expect(groupEntryBlocked({
      companions: [{}], approvalPolicy: 'HOST_ONLY', status: 'REJECTED',
    })).toBe(true);
    expect(groupEntryBlocked({
      companions: [], approvalPolicy: 'APPROVER_ONLY', branchApproved: false, status: 'PENDING_APPROVAL',
    })).toBe(false);
  });
});
