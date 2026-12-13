import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EntityManager } from 'typeorm';
import { ApprovalStepEntity, Visit, Visitor } from '../visitors/entities';
import { ScreeningOutcome } from '../visitors/screening.service';

/**
 * Approval workflow (functional scope: auto-approve rules, host approval, escalation):
 *
 * Policy resolution order:
 *   1. Explicit approvalPolicy on the visit (host may set HOST_THEN_APPROVER).
 *   2. Auto-approve rules for the branch (priority asc, first match wins):
 *        trusted company + N past visits + purpose → AUTO_APPROVE.
 *   3. Default HOST_ONLY.
 *
 * HOST_ONLY semantics: the host creating the invite IS the approval — no
 * approval step is created, the visit starts as INVITED, and check-in is
 * allowed from INVITED. (A host approving their own request would be
 * ceremony; explicit steps exist only when a second party must consent:
 * HOST_THEN_APPROVER or APPROVER_ONLY.)
 *
 * Escalation: each step has escalate_after_minutes (default 30). A scheduled
 * job (worker) finds pending steps past SLA and:
 *   - notif to the approver, then after a second window
 *   - reassigns to branch ADMIN and marks the original ESCALATED.
 */
@Injectable()
export class ApprovalPlanService {
  async build(visit: Visit, visitor: Visitor, screen: ScreeningOutcome, manager: EntityManager, assignedApprover?: string, hostApproved = false): Promise<{ autoApproved: boolean; steps: ApprovalStepEntity[] }> {
    const rule = await this.matchRule(visit, visitor);
    if (visit.source !== 'WALK_IN' && rule === 'AUTO_APPROVE') return { autoApproved: true, steps: [] };
    if (rule === 'REQUIRE_APPROVER' && !visit.approvalPolicy) visit.approvalPolicy = 'HOST_THEN_APPROVER';

    // HOST_ONLY: the host creating the invite IS the approval (no step is
    // created); the visit starts as INVITED and can be checked in directly.
    // HOST_THEN_APPROVER: host consent first, then a branch approver.
    // APPROVER_ONLY: no host step (e.g. high-clearance purposes).
    const steps: ApprovalStepEntity[] = [];
    let seq = 1;
    if (visit.approvalPolicy === 'HOST_THEN_APPROVER') {
      const host = this.mk(visit, seq++, visit.hostUserId, undefined, 30);
      if (hostApproved) Object.assign(host, { status: 'APPROVED', decidedBy: visit.hostUserId, decidedAt: new Date() });
      steps.push(host);
    }
    if (visit.approvalPolicy === 'HOST_THEN_APPROVER' || visit.approvalPolicy === 'APPROVER_ONLY') {
      // Dynamic role resolution: any user holding APPROVER at this branch; queue job assigns the least-loaded.
      steps.push(this.mk(visit, seq++, assignedApprover, 'APPROVER', 60));
    }
    if (steps.length) await manager.save(ApprovalStepEntity, steps);
    return { autoApproved: false, steps };
  }

  private mk(visit: Visit, seq: number, approverUserId: string | undefined, approverRole: string | undefined, escalateAfterMinutes: number): ApprovalStepEntity {
    return { id: randomUUID(), visitId: visit.id, seq, approverUserId, approverRole, status: 'PENDING', escalateAfterMinutes };
  }

  private async matchRule(visit: Visit, visitor: Visitor): Promise<'AUTO_APPROVE' | 'REQUIRE_APPROVER' | 'NONE'> {
    // branch auto_approve_rules lookup: company match, purpose match, min past visits
    return 'NONE';
  }
}
