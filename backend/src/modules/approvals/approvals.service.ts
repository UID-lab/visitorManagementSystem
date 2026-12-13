import { DateTime } from 'luxon';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthedUser } from '../../common/auth.types';
import { assertResourcePermission } from '../../common/guards/permissions.guard';
import { signPass } from '../checkin/pass-token';
import { QueueProducer } from '../queue/queue.producer';

import { isAssignee, priorUnresolved, reminderRecipients, type StepScope } from './pending-step';

@Injectable()
export class ApprovalsService {
  constructor(private ds: DataSource, private queue: QueueProducer) {}

  async pending(user: AuthedUser, branchId: string) {
    assertResourcePermission(user, user.tenantId, branchId, 'visit.approve');
    const steps: (StepScope & { id: string; evidenceCount: string | number; gadgets: unknown[] | string | null; companions: unknown[] | string | null })[] = await this.ds.query(
      `SELECT s.id, s.visit_id AS visitId, s.approver_role, s.approver_user_id,
              v.branch_id, v.tenant_id, v.source, v.purpose AS category, v.meeting_details AS meeting,
              v.declared_gadgets AS gadgets, vi.full_name AS visitor, u.full_name AS host,
              b.code AS branchCode, d.name AS hostDepartment,
              COALESCE(v.submitted_visitor->>'$.email', vi.email) AS email,
              COALESCE(v.submitted_visitor->>'$.phone', vi.phone) AS phone,
              COALESCE(v.submitted_visitor->>'$.nationality', vi.nationality) AS nationality,
              COALESCE(v.submitted_visitor->>'$.company', vi.company) AS company, v.visitor_division AS division,
              v.scheduled_start AS starts, v.scheduled_end AS ends,
              (SELECT COUNT(*) FROM visit_identity_evidence e WHERE e.visit_id=v.id) AS evidenceCount,
              s.reminded_at AS remindedAt, v.vehicle_no AS vehicleNo, v.group_companions AS companions, v.no_of_persons AS noOfPersons
       FROM approval_steps s JOIN visits v ON v.id=s.visit_id JOIN visitors vi ON vi.id=v.visitor_id
       JOIN users u ON u.id=v.host_user_id
       JOIN branches b ON b.id=v.branch_id AND b.tenant_id=v.tenant_id
       LEFT JOIN departments d ON d.id=u.department_id AND d.branch_id=v.branch_id
       WHERE v.tenant_id=? AND v.branch_id=? AND v.status='PENDING_APPROVAL' AND s.status='PENDING'
         AND NOT (${priorUnresolved})
       ORDER BY (s.reminded_at IS NOT NULL) DESC, s.reminded_at DESC, v.created_at ASC, v.id ASC, s.seq ASC, s.id ASC`, [user.tenantId, branchId],
    );
    return steps.filter(step => isAssignee(step, user)).slice(0, 50).map(({ tenant_id, branch_id, source, approver_user_id, approver_role, ...details }) => {
      const gadgets = typeof details.gadgets === 'string' ? JSON.parse(details.gadgets) : details.gadgets;
      const companions = typeof details.companions === 'string' ? JSON.parse(details.companions) : details.companions;
      return { ...details, evidenceCount: Number(details.evidenceCount), source, approvalStage: approver_user_id ? 'HOST' : approver_role, gadgets, companions: companions ?? [], requiresGadgetReview: Boolean(approver_role && gadgets?.length) };
    });
  }

  async history(user: AuthedUser, branchId: string, from: string, to: string,
    status?: string, search?: string, rawPage = '1') {
    assertResourcePermission(user, user.tenantId, branchId, 'visit.approve');
    const zone = 'Asia/Kolkata';
    const start = DateTime.fromISO(from ?? '', { zone }).startOf('day');
    const end = DateTime.fromISO(to ?? '', { zone }).startOf('day').plus({ days: 1 });
    const page = Number(rawPage);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
        !start.isValid || !end.isValid || end <= start || end.diff(start, 'days').days > 93 ||
        !Number.isInteger(page) || page < 1 || page > 10000 || (status && !['APPROVED','REJECTED'].includes(status)) ||
        (search && search.length > 120)) {
      throw new BadRequestException('Choose valid approval history filters and a range of up to 93 days');
    }
    const privileged = user.roles.some(role => role.roleCode === 'SUPER_ADMIN' ||
      (role.branchId === branchId && role.roleCode === 'BRANCH_ADMIN'));
    const scope = ` FROM approval_steps s JOIN visits v ON v.id=s.visit_id
      JOIN visitors vi ON vi.id=v.visitor_id JOIN users h ON h.id=v.host_user_id
      LEFT JOIN users actor ON actor.id=s.decided_by AND actor.tenant_id=v.tenant_id
      LEFT JOIN users assignee ON assignee.id=s.approver_user_id AND assignee.tenant_id=v.tenant_id
      WHERE v.tenant_id=? AND v.branch_id=? AND s.decided_at>=? AND s.decided_at<?
        AND s.status IN ('APPROVED','REJECTED')
        ${privileged ? '' : "AND (s.decided_by=? OR s.approver_user_id=?)"}
        ${search?.trim() ? "AND (LOCATE(?,vi.full_name)>0 OR LOCATE(?,h.full_name)>0 OR LOCATE(?,vi.company)>0)" : ''}`;
    const args = [user.tenantId, branchId, start.toJSDate(), end.toJSDate(),
      ...(privileged ? [] : [user.userId, user.userId]), ...(search?.trim() ? Array(3).fill(search.trim()) : [])];
    const [totals] = await this.ds.query(`SELECT COUNT(*) AS total, COALESCE(SUM(s.status='APPROVED'),0) AS approved,
      COALESCE(SUM(s.status='REJECTED'),0) AS rejected ${scope}`, args);
    const limit = 20;
    const rows = await this.ds.query(`SELECT s.id, s.visit_id AS visitId, s.status, s.decided_at AS decidedAt, s.comment,
      COALESCE(actor.full_name, assignee.full_name) AS reviewer, vi.full_name AS visitor, vi.company,
      h.full_name AS host, v.visitor_division AS division, v.no_of_persons AS persons, v.vehicle_no AS vehicleNo,
      v.declared_gadgets AS gadgets ${scope} ${status ? 'AND s.status=?' : ''}
      ORDER BY s.decided_at ASC, s.id ASC LIMIT ? OFFSET ?`, [...args, ...(status ? [status] : []), limit, (page - 1) * limit]);
    return { page, pageSize: limit, total: Number(totals.total), approved: Number(totals.approved), rejected: Number(totals.rejected),
      rows: rows.map((row: { gadgets: string | unknown[] | null }) => ({ ...row,
        gadgets: typeof row.gadgets === 'string' ? JSON.parse(row.gadgets) : row.gadgets ?? [] })) };
  }

  async remind(visitId: string, user: AuthedUser) {
    return this.ds.transaction(async em => {
      const [visit] = await em.query(
        'SELECT tenant_id, branch_id, status FROM visits WHERE id=? AND tenant_id=? FOR UPDATE', [visitId, user.tenantId],
      );
      if (!visit) throw new NotFoundException('Visit not found');
      assertResourcePermission(user, visit.tenant_id, visit.branch_id, 'checkin.execute');
      if (visit.status !== 'PENDING_APPROVAL') throw new ConflictException('This visit is not waiting for approval');

      const [step] = await em.query(
        `SELECT s.id, s.reminded_at > NOW(6) - INTERVAL 1 MINUTE AS recentlyReminded
         FROM approval_steps s WHERE s.visit_id=? AND s.status='PENDING' AND NOT (${priorUnresolved})
         ORDER BY s.seq LIMIT 1 FOR UPDATE`, [visitId],
      );
      if (!step) throw new ConflictException('There is no actionable approval step');
      if (Number(step.recentlyReminded)) throw new ConflictException('Wait one minute before sending another reminder');
      const recipients = await em.query(reminderRecipients, [step.id, visitId]);
      if (!recipients.length) throw new ConflictException('The current approval step has no eligible email recipient');

      await em.query('UPDATE approval_steps SET reminded_at=NOW(6) WHERE id=?', [step.id]);
      try {
        await this.queue.enqueueApprovalReminder(visitId, step.id);
      } catch {
        throw new ServiceUnavailableException('Could not queue the approval reminder. Try again.');
      }
      return { status: 'QUEUED' };
    });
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
      await em.query('UPDATE approval_steps SET status=?, decided_at=NOW(6), decided_by=?, comment=? WHERE id=?',
        [decision, user.userId, comment ?? null, stepId]);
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
