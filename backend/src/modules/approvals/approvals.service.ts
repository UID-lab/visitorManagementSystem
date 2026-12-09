import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthedUser } from '../../common/auth.types';
import { assertResourcePermission } from '../../common/guards/permissions.guard';
import { signPass } from '../checkin/pass-token';
import { QueueProducer } from '../queue/queue.producer';

const priorUnresolved = `EXISTS (SELECT 1 FROM approval_steps prev
  WHERE prev.visit_id=s.visit_id AND prev.seq<s.seq AND prev.status NOT IN ('APPROVED','SKIPPED'))`;

type StepScope = { tenant_id: string; branch_id: string; approver_user_id: string | null; approver_role: string | null };

function isAssignee(step: StepScope, user: AuthedUser) {
  return step.approver_user_id ? step.approver_user_id === user.userId
    : user.roles.some(role => role.branchId === step.branch_id
      && (role.roleCode === step.approver_role || role.roleCode === 'BRANCH_ADMIN'));
}

@Injectable()
export class ApprovalsService {
  constructor(private ds: DataSource, private queue: QueueProducer) {}

  async pending(user: AuthedUser, branchId: string) {
    assertResourcePermission(user, user.tenantId, branchId, 'visit.approve');
    const steps: (StepScope & { id: string; gadgets: unknown[] | string | null })[] = await this.ds.query(
      `SELECT s.id, s.visit_id AS visitId, s.approver_role, s.approver_user_id,
              v.branch_id, v.tenant_id, v.purpose AS category, v.meeting_details AS meeting,
              v.declared_gadgets AS gadgets, vi.full_name AS visitor, u.full_name AS host
       FROM approval_steps s JOIN visits v ON v.id=s.visit_id JOIN visitors vi ON vi.id=v.visitor_id
       JOIN users u ON u.id=v.host_user_id
       WHERE v.tenant_id=? AND v.branch_id=? AND v.status='PENDING_APPROVAL' AND s.status='PENDING'
         AND NOT (${priorUnresolved})
       ORDER BY v.scheduled_start, s.id`, [user.tenantId, branchId],
    );
    return steps.filter(step => isAssignee(step, user)).slice(0, 50).map(({ tenant_id, branch_id, approver_user_id, approver_role, ...details }) => ({
      ...details, gadgets: typeof details.gadgets === 'string' ? JSON.parse(details.gadgets) : details.gadgets,
      requiresGadgetReview: Boolean(approver_role && details.gadgets?.length),
    }));
  }

  async decide(stepId: string, user: AuthedUser, decision: 'APPROVED' | 'REJECTED', gadgetsReviewed: boolean, comment?: string) {
    const confirmed = await this.ds.transaction(async em => {
      const [step] = await em.query(
        `SELECT s.*, v.status AS visit_status, v.scheduled_end, v.source, v.declared_gadgets AS gadgets,
                v.tenant_id, v.branch_id, ${priorUnresolved} AS waiting
         FROM approval_steps s JOIN visits v ON v.id=s.visit_id WHERE s.id=? FOR UPDATE`, [stepId],
      );
      if (!step) throw new NotFoundException('Step not found');
      assertResourcePermission(user, step.tenant_id, step.branch_id, 'visit.approve');
      if (!isAssignee(step, user)) throw new ForbiddenException('This approval is assigned to someone else');
      if (step.status !== 'PENDING' || step.visit_status !== 'PENDING_APPROVAL' || Number(step.waiting) !== 0) {
        throw new ConflictException('This step is resolved or waiting for the previous reviewer');
      }
      const gadgets = typeof step.gadgets === 'string' ? JSON.parse(step.gadgets) : step.gadgets;
      if (decision === 'APPROVED' && step.approver_role && gadgets?.length && !gadgetsReviewed) {
        throw new ConflictException('Confirm that all declared gadgets were reviewed');
      }
      await em.query('UPDATE approval_steps SET status=?, decided_at=NOW(6), comment=? WHERE id=?',
        [decision, comment ?? null, stepId]);
      if (decision === 'REJECTED') {
        await em.query("UPDATE visits SET status='REJECTED' WHERE id=?", [step.visit_id]);
        return { status: decision, visitApproved: false };
      }
      const [remaining] = await em.query(
        "SELECT id FROM approval_steps WHERE visit_id=? AND status NOT IN ('APPROVED','SKIPPED') LIMIT 1",
        [step.visit_id],
      );
      if (remaining) return { status: decision, visitApproved: false };
      await em.query("UPDATE visits SET status='APPROVED' WHERE id=?", [step.visit_id]);
      return { status: decision, visitApproved: true,
        invitation: step.source === 'PRE_REG' ? { id: step.visit_id, end: new Date(step.scheduled_end) } : undefined };
    });
    const { invitation, ...result } = confirmed;
    if (invitation) {
      return { ...result, invitationQueued: await this.queue.enqueueInvite(invitation.id, signPass(invitation.id, invitation.end))
        .then(() => true, () => false) };
    }
    return result;
  }
}
