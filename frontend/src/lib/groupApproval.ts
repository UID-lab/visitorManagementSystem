export interface GroupApprovalReview {
  companions?: unknown[];
  approvalPolicy?: string;
  branchApproved?: boolean;
  status: string;
}

/** Supplementary client check; the server remains the authoritative gate. */
export function groupEntryBlocked(review: GroupApprovalReview): boolean {
  const isGroup = Boolean(review.companions?.length);
  if (!isGroup) return false;
  if (review.status === 'REJECTED') return true;
  const needsApprover = ['HOST_THEN_APPROVER', 'APPROVER_ONLY'].includes(review.approvalPolicy ?? '');
  return needsApprover && review.branchApproved !== true;
}
