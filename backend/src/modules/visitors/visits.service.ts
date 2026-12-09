import { Injectable, UnprocessableEntityException, ConflictException, ForbiddenException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { EntityManager, DataSource } from 'typeorm';
import { Visitor, Visit } from './entities';
import { signPass } from '../checkin/pass-token';
import { CreateVisitInput } from './visit.dto';
import { QueueProducer } from '../queue/queue.producer';
import { ApprovalPlanService } from '../approvals/approval-plan.service';
import { ScreeningService } from './screening.service';

/**
 * Visitor lifecycle (invited → approved → checked_in → checked_out):
 *
 *  1. resolve-or-create visitor identity via identityHash (repeat recognition)
 *  2. screening against blacklist + watchlist (result stored; BLOCK hard-fails)
 *  3. resolve approval plan: auto-approve rules → steps (host, then approver)
 *  4. create visit, generate signed QR token, queue invite notifications
 *
 * Steps 2 and 4's async parts are queued; the synchronous path is DB-only so
 * the host/reception UX never waits on SMS/email providers.
 */
@Injectable()
export class VisitsService {
  constructor(
    private ds: DataSource,
    private queue: QueueProducer,
    private approvalPlan: ApprovalPlanService,
    private screening: ScreeningService,
  ) {}

  static identityHash(tenantId: string, phone: string, email?: string) {
    const norm = (s: string) => s.trim().toLowerCase();
    return createHash('sha256').update(`${tenantId}|${norm(phone)}|${norm(email ?? '')}`).digest('hex');
  }

  async resolveVisitor(tenantId: string, input: CreateVisitInput['visitor'], manager: EntityManager): Promise<Visitor> {
    const hash = VisitsService.identityHash(tenantId, input.phone, input.email);
    const existing = await manager.getRepository(Visitor).findOne({ where: { tenantId, identityHash: hash } });
    if (existing) {
      if (existing.isBlacklisted && (!existing.blacklistUntil || existing.blacklistUntil > new Date()))
        throw new ConflictException({ code: 'VISITOR_BLACKLISTED', message: 'This visitor is blacklisted and cannot be registered.' });
      return existing;
    }
    const v = new Visitor();
    v.id = randomUUID();
    v.tenantId = tenantId;
    v.identityHash = hash;
    v.fullName = input.fullName;
    v.phone = input.phone;
    v.email = input.email;
    v.company = input.company;
    v.division = input.division;
    v.consentAt = new Date(); // DPDP consent captured at registration
    return manager.save(v);
  }

  async createVisit(tenantId: string, input: CreateVisitInput): Promise<{ visit: Visit; qrToken: string; hostName: string; branchName: string }> {
    const scheduledStart = new Date(input.scheduledStart);
    const scheduledEnd = new Date(input.scheduledEnd);
    if (!(scheduledEnd > scheduledStart))
      throw new UnprocessableEntityException('End must be after start');

    const result = await this.ds.transaction(async (em) => {
      const host = await em.query(
        `SELECT u.id, u.full_name AS hostName, b.name AS branchName FROM users u JOIN user_roles ur ON u.id = ur.user_id
         JOIN roles r ON r.id = ur.role_id JOIN branches b ON b.id = ur.branch_id
         WHERE u.id = ? AND u.tenant_id = ? AND b.id = ? AND b.tenant_id = ?
           AND r.code = 'HOST' AND u.is_active = TRUE`,
        [input.hostUserId, tenantId, input.branchId, tenantId],
      );
      if (!host.length) throw new ForbiddenException('Host must be active at the visit branch');
      const visitor = await this.resolveVisitor(tenantId, input.visitor, em);
      const screen = await this.screening.screen(tenantId, visitor);
      if (screen.matchType === 'BLACKLIST') throw new ConflictException({ code: 'VISITOR_BLACKLISTED', message: screen.detail });

      const visit = await em.save(Visit, {
        id: randomUUID(), tenantId, branchId: input.branchId, visitorId: visitor.id,
        hostUserId: input.hostUserId, purpose: input.purpose, source: input.source ?? 'WALK_IN',
        scheduledStart, scheduledEnd,
        submittedVisitor: { ...input.visitor }, visitorDivision: input.visitor.division ?? visitor.division,
        status: 'PENDING_APPROVAL', approvalPolicy: input.approvalPolicy ?? 'HOST_ONLY',
        noOfPersons: input.noOfPersons ?? 1, recurrenceRule: input.recurrenceRule,
      });

      // Resolve approval plan; AUTO rules can approve immediately.
      const plan = await this.approvalPlan.build(visit, visitor, screen, em);
      // HOST_ONLY: host creating the visit implicitly approves it → INVITED.
      // HOST_THEN_APPROVER / APPROVER_ONLY: needs an explicit decision → PENDING_APPROVAL.
      // AUTO: rule fired → APPROVED.
      if (plan.autoApproved) {
        visit.status = 'APPROVED';
      } else if (plan.steps.length === 0) {
        visit.status = 'INVITED'; // HOST_ONLY
      } else {
        visit.status = 'PENDING_APPROVAL';
      }

      await em.update(Visit, visit.id, { status: visit.status });
      return { visit, qrToken: signPass(visit.id, scheduledEnd), hostName: host[0].hostName, branchName: host[0].branchName };
    });
    const jobs = [this.queue.enqueueScreening(result.visit.id)];
    if (result.visit.source === 'PRE_REG') jobs.push(this.queue.enqueueInvite(result.visit.id, result.qrToken));
    await Promise.allSettled(jobs);
    return result;
  }
}
