import { AuthedUser } from '../../common/auth.types';

export const priorUnresolved = `EXISTS (SELECT 1 FROM approval_steps prev
  WHERE prev.visit_id=s.visit_id AND prev.seq<s.seq AND prev.status NOT IN ('APPROVED','SKIPPED'))`;

export const reminderRecipients = `SELECT DISTINCT v.id AS visitId, u.email, COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS visitor, b.name AS branch
  FROM approval_steps s JOIN visits v ON v.id=s.visit_id
  JOIN visitors vi ON vi.id=v.visitor_id AND vi.tenant_id=v.tenant_id
  JOIN branches b ON b.id=v.branch_id AND b.tenant_id=v.tenant_id
  JOIN users u ON u.tenant_id=v.tenant_id AND u.is_active AND u.email IS NOT NULL AND u.email<>''
  WHERE s.id=? AND s.visit_id=? AND s.status='PENDING' AND v.status='PENDING_APPROVAL' AND NOT (${priorUnresolved})
    AND (s.approver_user_id IS NULL OR u.id=s.approver_user_id)
    AND (s.approver_role IS NULL OR EXISTS (
      SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id
      WHERE ur.user_id=u.id AND ur.branch_id=v.branch_id AND r.code=s.approver_role))`;

export type StepScope = { source: string; tenant_id: string; branch_id: string; approver_user_id: string | null; approver_role: string | null };

export function isAssignee(step: StepScope, user: AuthedUser) {
  if (step.approver_user_id && step.approver_user_id !== user.userId) return false;
  if (step.approver_user_id && !step.approver_role) return true;
  return user.roles.some(role => role.branchId === step.branch_id
      && (role.roleCode === step.approver_role || (!step.approver_user_id && step.source !== 'WALK_IN' && role.roleCode === 'BRANCH_ADMIN')));
}
