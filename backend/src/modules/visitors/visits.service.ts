import { Injectable, UnprocessableEntityException, ConflictException, ForbiddenException } from '@nestjs/common';
import { createHmac, createHash, randomUUID } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Visitor, Visit } from './entities';
import { AppConfig } from '../../config/config.service';
import { QueueProducer } from '../queue/queue.producer';
import { ApprovalPlanService } from '../approvals/approval-plan.service';
import { ScreeningService } from './screening.service';

export interface CreateVisitInput {
  branchId: string;
  visitor: { visitorId?: string; fullName: string; phone: string; email?: string; company?: string };
  hostUserId: string;
  purpose: Visit['purpose'];
  source?: 'PRE_REG' | 'WALK_IN';
  scheduledStart: Date;
  scheduledEnd: Date;
  approvalPolicy?: Visit['approvalPolicy'];
  noOfPersons?: number;
  recurrenceRule?: string;
  notes?: string;
}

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
    @InjectRepository(Visit) private visits: Repository<Visit>,
    @InjectRepository(Visitor) private visitorRepo: Repository<Visitor>,
    private ds: DataSource,
    private queue: QueueProducer,
    private approvalPlan: ApprovalPlanService,
    private screening: ScreeningService,
  ) {}

  static identityHash(tenantId: string, phone: string, email?: string) {
    const norm = (s: string) => s.trim().toLowerCase();
    return createHash('sha256').update(`${tenantId}|${norm(phone)}|${norm(email ?? '')}`).digest('hex');
  }

  async resolveVisitor(tenantId: string, input: CreateVisitInput['visitor']): Promise<Visitor> {
    const hash = VisitsService.identityHash(tenantId, input.phone, input.email);
    const existing = await this.visitorRepo.findOne({ where: { tenantId, identityHash: hash } });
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
    v.consentAt = new Date(); // DPDP consent captured at registration
    return this.visitorRepo.save(v);
  }

  async createVisit(tenantId: string, input: CreateVisitInput): Promise<{ visit: Visit; qrToken: string }> {
    const scheduledStart = new Date(input.scheduledStart);
    const scheduledEnd = new Date(input.scheduledEnd);
    if (!(scheduledEnd > scheduledStart))
      throw new UnprocessableEntityException('End must be after start');

    return this.ds.transaction(async (em) => {
      const host = await em.query(
        `SELECT u.id FROM users u JOIN user_roles ur ON u.id = ur.user_id
         JOIN roles r ON r.id = ur.role_id JOIN branches b ON b.id = ur.branch_id
         WHERE u.id = ? AND u.tenant_id = ? AND b.id = ? AND b.tenant_id = ?
           AND r.code = 'HOST' AND u.is_active = TRUE`,
        [input.hostUserId, tenantId, input.branchId, tenantId],
      );
      if (!host.length) throw new ForbiddenException('Host must be active at the visit branch');
      const visitor = await this.resolveVisitor(tenantId, input.visitor);
      const screen = await this.screening.screen(tenantId, visitor);
      if (screen.matchType === 'BLACKLIST') throw new ConflictException({ code: 'VISITOR_BLACKLISTED', message: screen.detail });

      const visit = await em.save(Visit, {
        id: randomUUID(), tenantId, branchId: input.branchId, visitorId: visitor.id,
        hostUserId: input.hostUserId, purpose: input.purpose, source: input.source ?? 'WALK_IN',
        scheduledStart, scheduledEnd,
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

      const qrToken = this.signQr(visit.id, scheduledEnd);

      // Async side effects — queued, never blocking:
      await this.queue.enqueueScreening(visit.id);        // full re-screen
      if (visit.source === 'PRE_REG')
        await this.queue.enqueueInvite(visit.id, qrToken); // email + SMS with QR

      await em.update(Visit, visit.id, { status: visit.status });
      return { visit, qrToken };
    });
  }

  /**
   * Signed QR (D3): payload = v1|visitId|exp|hmac.
   * Stateless verification at the gate; revocation via Redis blacklist.
   */
  signQr(visitId: string, exp: Date): string {
    const expSec = Math.floor(exp.getTime() / 1000) + 6 * 3600; // grace window after scheduled end
    const payload = `v1|${visitId}|${expSec}`;
    const sig = createHmac('sha256', AppConfig.qr.secret).update(payload).digest('base64url');
    return `${payload}|${sig}`;
  }

  static verifyQr(token: string): { visitId: string } | null {
    const parts = token.split('|');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const payload = parts.slice(0, 3).join('|');
    const expect = createHmac('sha256', process.env.QR_SIGNING_SECRET!).update(payload).digest('base64url');
    if (expect !== parts[3] || Number(parts[2]) < Math.floor(Date.now() / 1000)) return null;
    return { visitId: parts[1] };
  }
}
