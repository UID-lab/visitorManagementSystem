import { DateTime } from 'luxon';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthedUser } from '../../common/auth.types';
import { assertResourcePermission } from '../../common/guards/permissions.guard';
import { recordVisitorPass } from '../queue/pass-email';
import { QueueProducer } from '../queue/queue.producer';

import { isAssignee, priorUnresolved, reminderRecipients, type StepScope } from './pending-step';

@Injectable()
export class ApprovalsService {
  constructor(private ds: DataSource, private queue: QueueProducer) {}

  async pending(user: AuthedUser, branchId: string | undefined, includeTracked = false) {
    const superAdmin = user.roles.some(role => role.roleCode === 'SUPER_ADMIN');
    if (branchId) assertResourcePermission(user, user.tenantId, branchId, 'visit.approve');
    else if (!superAdmin) throw new ForbiddenException();
    const steps: (StepScope & { id: string; visitId: string; evidenceCount: string | number; visitStatus: string;
      hostOwner: string; blocked: string | number; stepStatus: string; nextRole: string | null; nextId: string | null;
      gadgets: unknown[] | string | null; companions: unknown[] | string | null })[] = await this.ds.query(
      `SELECT COALESCE(s.id,v.id) AS id, v.id AS visitId, s.approver_role, s.approver_user_id, s.status AS stepStatus,
              v.status AS visitStatus, v.host_user_id AS hostOwner, ${priorUnresolved} AS blocked,
              pending.approver_role AS nextRole, pending.id AS nextId,
              v.branch_id, v.tenant_id, v.source, v.purpose AS category, v.meeting_details AS meeting,
              v.declared_gadgets AS gadgets, COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS visitor, u.full_name AS host,
              b.code AS branchCode, d.name AS hostDepartment,
              COALESCE(v.submitted_visitor->>'$.email', vi.email) AS email,
              COALESCE(v.submitted_visitor->>'$.phone', vi.phone) AS phone,
              COALESCE(v.submitted_visitor->>'$.nationality', vi.nationality) AS nationality,
              COALESCE(v.submitted_visitor->>'$.company', vi.company) AS company, v.visitor_division AS division,
              v.scheduled_start AS starts, v.scheduled_end AS ends,
              (SELECT COUNT(*) FROM visit_identity_evidence e WHERE e.visit_id=v.id) AS evidenceCount,
              (SELECT MAX(r.reminded_at) FROM approval_steps r WHERE r.visit_id=v.id AND v.status='PENDING_APPROVAL') AS remindedAt,
              v.vehicle_no AS vehicleNo, v.group_companions AS companions, v.no_of_persons AS noOfPersons
       FROM visits v LEFT JOIN approval_steps s ON s.visit_id=v.id JOIN visitors vi ON vi.id=v.visitor_id
       JOIN users u ON u.id=v.host_user_id
       JOIN branches b ON b.id=v.branch_id AND b.tenant_id=v.tenant_id
       LEFT JOIN departments d ON d.id=u.department_id AND d.branch_id=v.branch_id
       LEFT JOIN approval_steps pending ON pending.id=(SELECT nxt.id FROM approval_steps nxt
         WHERE nxt.visit_id=v.id AND nxt.status='PENDING' ORDER BY nxt.seq,nxt.id LIMIT 1)
       WHERE v.tenant_id=? ${branchId ? 'AND v.branch_id=?' : ''} AND (
         (v.status='PENDING_APPROVAL' AND s.status='PENDING' AND NOT (${priorUnresolved}))
         ${includeTracked ? "OR (?=1 OR (v.source='PRE_REG' AND (v.host_user_id=? OR s.approver_user_id=?)))" : ''})
       ORDER BY (v.status='PENDING_APPROVAL') DESC, remindedAt DESC, v.created_at DESC, v.id DESC, s.seq ASC, s.id ASC`,
      [user.tenantId, ...(branchId ? [branchId] : []), ...(includeTracked ? [superAdmin ? 1 : 0, user.userId, user.userId] : [])],
    );
    const visible = new Map<string, object>();
    const actionable = new Set<string>();
    for (const { tenant_id, branch_id, source, approver_user_id, approver_role, hostOwner, stepStatus, blocked, nextRole, nextId, ...details } of steps) {
      const assigned = isAssignee({ tenant_id, branch_id, source, approver_user_id, approver_role }, user);
      const canDecide = assigned && stepStatus === 'PENDING' && details.visitStatus === 'PENDING_APPROVAL' && !Number(blocked);
      const mayTrack = includeTracked && (superAdmin || (source === 'PRE_REG' && (hostOwner === user.userId || (approver_user_id === user.userId && assigned))));
      if ((!canDecide && !mayTrack) || (visible.has(details.visitId) && (!canDecide || actionable.has(details.visitId)))) continue;
      const gadgets = typeof details.gadgets === 'string' ? JSON.parse(details.gadgets) : details.gadgets;
      const companions = typeof details.companions === 'string' ? JSON.parse(details.companions) : details.companions;
      visible.set(details.visitId, { ...details, evidenceCount: Number(details.evidenceCount), source, canDecide,
        approvalStage: canDecide ? approver_role ?? 'HOST' : nextId ? nextRole ?? 'HOST' : null,
        gadgets, companions: companions ?? [], requiresGadgetReview: Boolean(canDecide && approver_role && gadgets?.length) });
      if (canDecide) actionable.add(details.visitId);
    }
    return [...visible.values()].slice(0, 50);
  }

  async gateQueue(user: AuthedUser, branchId: string) {
    assertResourcePermission(user, user.tenantId, branchId, 'checkin.execute');
    return this.ds.query(`SELECT v.id AS visitId, COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS visitor,
      h.full_name AS host, v.scheduled_start AS starts,
      (SELECT MAX(r.reminded_at) FROM approval_steps r WHERE r.visit_id=v.id) AS remindedAt
      FROM visits v JOIN visitors vi ON vi.id=v.visitor_id JOIN users h ON h.id=v.host_user_id
      WHERE v.tenant_id=? AND v.branch_id=? AND v.status='PENDING_APPROVAL'
      ORDER BY remindedAt DESC,v.created_at DESC,v.id DESC LIMIT 50`, [user.tenantId, branchId]);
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
    // A decision is either a recorded approval step, or the host's own approval of a pre-registration: under the
    // default HOST_ONLY policy no approval_steps row is created at all (see ApprovalPlanService), so those visits
    // would otherwise never appear here even though "Recent decisions" lists them.
    const scope = ` FROM (
        SELECT s0.id, s0.visit_id, s0.status, s0.decided_at, s0.comment, s0.decided_by, s0.approver_user_id
          FROM approval_steps s0 WHERE s0.status IN ('APPROVED','REJECTED')
        UNION ALL
        SELECT v0.id, v0.id, 'APPROVED', v0.created_at, NULL, v0.host_user_id, v0.host_user_id
          FROM visits v0 WHERE v0.source='PRE_REG' AND v0.status NOT IN ('PENDING_APPROVAL','REJECTED','CANCELLED')
            AND NOT EXISTS (SELECT 1 FROM approval_steps x WHERE x.visit_id=v0.id)
      ) s JOIN visits v ON v.id=s.visit_id
      JOIN visitors vi ON vi.id=v.visitor_id JOIN users h ON h.id=v.host_user_id
      LEFT JOIN users actor ON actor.id=s.decided_by AND actor.tenant_id=v.tenant_id
      LEFT JOIN users assignee ON assignee.id=s.approver_user_id AND assignee.tenant_id=v.tenant_id
      WHERE v.tenant_id=? AND v.branch_id=? AND s.decided_at>=? AND s.decided_at<?
        ${privileged ? '' : "AND (s.decided_by=? OR s.approver_user_id=?)"}
        ${search?.trim() ? "AND (LOCATE(?,COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name))>0 OR LOCATE(?,h.full_name)>0 OR LOCATE(?,COALESCE(v.submitted_visitor->>'$.company',vi.company))>0)" : ''}`;
    const args = [user.tenantId, branchId, start.toJSDate(), end.toJSDate(),
      ...(privileged ? [] : [user.userId, user.userId]), ...(search?.trim() ? Array(3).fill(search.trim()) : [])];
    const [totals] = await this.ds.query(`SELECT COUNT(*) AS total, COALESCE(SUM(s.status='APPROVED'),0) AS approved,
      COALESCE(SUM(s.status='REJECTED'),0) AS rejected ${scope}`, args);
    const limit = 20;
    const rows = await this.ds.query(`SELECT s.id, s.visit_id AS visitId, s.status, s.decided_at AS decidedAt, s.comment,
      COALESCE(actor.full_name, assignee.full_name) AS reviewer, COALESCE(v.submitted_visitor->>'$.fullName', vi.full_name) AS visitor,
      COALESCE(v.submitted_visitor->>'$.company', vi.company) AS company,
      h.full_name AS host, v.visitor_division AS division, v.no_of_persons AS persons, v.vehicle_no AS vehicleNo,
      v.declared_gadgets AS gadgets ${scope} ${status ? 'AND s.status=?' : ''}
      ORDER BY s.decided_at DESC, s.id DESC LIMIT ? OFFSET ?`, [...args, ...(status ? [status] : []), limit, (page - 1) * limit]);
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
        await this.queue.enqueueApprovalReminder(visitId, step.id, em);
      } catch {
        throw new ServiceUnavailableException('Could not queue the approval reminder. Try again.');
      }
      return { status: 'QUEUED' };
    });
  }

  async decide(stepId: string, user: AuthedUser, decision: 'APPROVED' | 'REJECTED', gadgetsReviewed: boolean, comment?: string) {
    return this.ds.transaction(async em => {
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
      const invitationQueued = await recordVisitorPass(em, step.visit_id, 'confirmed');
      return { status: decision, visitApproved: true, invitationQueued };
    });
  }
}
