import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';

/**
 * Approval decision handling. Idempotent per step: a decided step rejects
 * further decisions with 409. The visit status advances only when the
 * LAST pending step is satisfied — enforced in the same transaction.
 */
@Injectable()
export class ApprovalsService {
  constructor(private ds: DataSource) {}

  async decide(stepId: string, deciderUserId: string, decision: 'APPROVED' | 'REJECTED', comment?: string) {
    return this.ds.transaction(async (em) => {
      const step = await em.query(
        `SELECT s.*, v.status AS visit_status, v.id AS visit_id, s.seq,
                (SELECT MAX(seq) FROM approval_steps WHERE visit_id = s.visit_id) AS max_seq
         FROM approval_steps s JOIN visits v ON v.id = s.visit_id WHERE s.id = ? FOR UPDATE`,
        [stepId],
      ).then((r: any[]) => r[0]);

      if (!step) throw new NotFoundException('Step not found');
      if (step.status !== 'PENDING') throw new ConflictException({ code: 'STEP_ALREADY_DECIDED', message: 'This step is already resolved' });
      // Approver authorization: explicit assignee, or holds the step's role at the branch.
      // (role resolution done by the controller via PermissionsGuard + explicit check)
      if (decision === 'REJECTED') {
        await em.query(`UPDATE approval_steps SET status='REJECTED', decided_at=NOW(6), comment=? WHERE id=?`, [comment, stepId]);
        await em.query(`UPDATE visits SET status='REJECTED' WHERE id=?`, [step.visit_id]);
        return { status: 'REJECTED' };
      }
      await em.query(`UPDATE approval_steps SET status='APPROVED', decided_at=NOW(6), comment=? WHERE id=?`, [comment, stepId]);
      if (Number(step.seq) === Number(step.max_seq)) {
        await em.query(`UPDATE visits SET status='APPROVED' WHERE id=?`, [step.visit_id]);
        return { status: 'APPROVED', visitApproved: true };
      }
      return { status: 'APPROVED', visitApproved: false };
    });
  }

  /** Called by the worker's escalation cron every 5 minutes. */
  async escalateStaleSteps() {
    const stale = await this.ds.query(
      `SELECT s.id, s.visit_id, s.approver_role, s.escalate_after_minutes, s.created_at IS NULL AS created_missing
       FROM approval_steps s
       WHERE s.status='PENDING' AND TIMESTAMPADD(MINUTE, s.escalate_after_minutes, s.created_at) < NOW(6) LIMIT 100`,
    );
    for (const s of stale) {
      // move to branch admin
      await this.ds.query(
        `UPDATE approval_steps SET status='ESCALATED', escalated_to=(
           SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id
           WHERE r.code='BRANCH_ADMIN' AND ur.branch_id=(SELECT branch_id FROM visits WHERE id=?)
           LIMIT 1) WHERE id=?`,
        [s.visit_id, s.id],
      );
      // and open a new step for the admin
      await this.ds.query(
        `INSERT INTO approval_steps (id, visit_id, seq, approver_user_id, status, escalate_after_minutes)
         VALUES (?, ?, (SELECT MAX(seq)+1 FROM approval_steps WHERE visit_id=?), (SELECT escalated_to FROM approval_steps WHERE id=?), 'PENDING', 60)`,
        [randomUUID(), s.visit_id, s.visit_id, s.id],
      );
    }
    return stale.length;
  }
}
