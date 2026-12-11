import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { Injectable, UnprocessableEntityException, ConflictException, ForbiddenException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { EntityManager, DataSource } from 'typeorm';
import { Visitor, Visit } from './entities';
import { signPass } from '../checkin/pass-token';
import { CreateVisitInput } from './visit.dto';
import { QueueProducer } from '../queue/queue.producer';
import { ApprovalPlanService } from '../approvals/approval-plan.service';
import { decodeIdentityEvidence } from './identity-evidence';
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
    v.nationality = input.nationality;
    v.email = input.email;
    v.company = input.company;
    v.division = input.division;
    v.consentAt = new Date(); // DPDP consent captured at registration
    return manager.save(v);
  }

  private assertPhone(phone: string, nationality?: CountryCode) {
    const parsed = parsePhoneNumberFromString(phone);
    if (!parsed?.isPossible() || (nationality && parsed.countryCallingCode !== getCountryCallingCode(nationality))) {
      throw new UnprocessableEntityException('Enter a phone number with the calling code for the selected country');
    }
  }

  async createVisit(tenantId: string, input: CreateVisitInput): Promise<{ visit: Visit; qrToken: string; hostName: string; branchName: string }> {
    this.assertPhone(input.visitor.phone, input.visitor.nationality);
    for (const person of input.companions ?? []) {
      if (person.phone) this.assertPhone(person.phone, person.nationality);
    }
    const evidence = decodeIdentityEvidence(input);
    const scheduledStart = new Date(input.scheduledStart);
    const scheduledEnd = new Date(input.scheduledEnd);
    if (!(scheduledEnd > scheduledStart))
      throw new UnprocessableEntityException('End must be after start');

    const gadgets = input.gadgets ?? [];
    const serials = new Set(gadgets.map(item => item.serialNumber.toLowerCase()));
    if (serials.size !== gadgets.length) throw new UnprocessableEntityException('Gadget serial numbers must be unique');
    for (const gadget of gadgets) {
      if (!gadget.picture) continue;
      const [format, encoded] = gadget.picture.split(',');
      const bytes = Buffer.from(encoded, 'base64');
      const valid = format === 'data:image/png;base64' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
        : format === 'data:image/jpeg;base64' ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
      if (!valid || bytes.length > 36_000) throw new UnprocessableEntityException('Invalid gadget image');
    }
    const result = await this.ds.transaction(async (em) => {
      const host = await em.query(
        `SELECT u.id, u.full_name AS hostName, b.name AS branchName FROM users u JOIN user_roles ur ON u.id = ur.user_id
         JOIN roles r ON r.id = ur.role_id JOIN branches b ON b.id = ur.branch_id
         WHERE u.id = ? AND u.tenant_id = ? AND b.id = ? AND b.tenant_id = ?
           AND r.code = 'HOST' AND u.is_active = TRUE AND UPPER(TRIM(u.employee_code)) = UPPER(?)`,
        [input.hostUserId, tenantId, input.branchId, tenantId, input.hostEmployeeId],
      );
      if (!host.length) throw new ForbiddenException('Host employee ID does not match an active host at this branch');
      const visitor = await this.resolveVisitor(tenantId, input.visitor, em);
      const screen = await this.screening.screen(tenantId, visitor);
      if (screen.matchType === 'BLACKLIST') throw new ConflictException({ code: 'VISITOR_BLACKLISTED', message: screen.detail });

      const visit = await em.save(Visit, {
        id: randomUUID(), tenantId, branchId: input.branchId, visitorId: visitor.id,
        hostUserId: input.hostUserId, purpose: input.meeting.category,
        meetingDetails: input.meeting, declaredGadgets: gadgets, source: input.source ?? 'WALK_IN',
        scheduledStart, scheduledEnd,
        submittedVisitor: { ...input.visitor }, visitorDivision: input.visitor.division ?? visitor.division,
        status: 'PENDING_APPROVAL', approvalPolicy: input.source !== 'PRE_REG' && input.approvalPolicy !== 'HOST_THEN_APPROVER'
          ? 'APPROVER_ONLY' : gadgets.length && !['HOST_THEN_APPROVER', 'APPROVER_ONLY'].includes(input.approvalPolicy ?? '')
          ? 'APPROVER_ONLY' : input.approvalPolicy ?? 'HOST_ONLY',
        vehicleNo: input.vehicleNo, companions: input.companions,
        noOfPersons: input.companions ? input.companions.length + 1 : input.noOfPersons ?? 1, recurrenceRule: input.recurrenceRule,
      });

      if (evidence.length) {
        await em.query('INSERT INTO visit_identity_evidence (visit_id, person_index, face, government_id) VALUES ' +
          evidence.map(() => '(?,?,?,?)').join(','), evidence.flatMap(({ face, governmentId }, index) =>
            [visit.id, index, face, governmentId]));
      }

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
    if (result.visit.source === 'PRE_REG' && result.visit.status !== 'PENDING_APPROVAL') jobs.push(this.queue.enqueueInvite(result.visit.id, result.qrToken));
    await Promise.allSettled(jobs);
    return result;
  }
}
