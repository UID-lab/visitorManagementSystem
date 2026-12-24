import { evidenceRow } from './evidence-crypto';
import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { Injectable, UnprocessableEntityException, ConflictException, ForbiddenException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { EntityManager, DataSource } from 'typeorm';
import { Visitor, Visit } from './entities';
import { signPass } from '../checkin/pass-token';
import { CreateVisitInput } from './visit.dto';
import { recordVisitorPass } from '../queue/pass-email';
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
    await manager.query(
      `INSERT INTO visitors (id, tenant_id, identity_hash, full_name, phone, nationality, email, company, division, consent_at)
       VALUES (?,?,?,?,?,?,?,?,?,NOW(6)) ON DUPLICATE KEY UPDATE id=id`,
      [randomUUID(), tenantId, hash, input.fullName, input.phone, input.nationality ?? null,
        input.email ?? null, input.company ?? null, input.division ?? null],
    );
    const visitor = await manager.getRepository(Visitor).findOneOrFail({
      where: { tenantId, identityHash: hash }, lock: { mode: 'pessimistic_write' },
    });
    if (visitor.isBlacklisted && (!visitor.blacklistUntil || visitor.blacklistUntil > new Date()))
      throw new ConflictException({ code: 'VISITOR_BLACKLISTED', message: 'This visitor is blacklisted and cannot be registered.' });
    return visitor;
  }

  private assertPhone(phone: string, nationality?: CountryCode) {
    const parsed = parsePhoneNumberFromString(phone);
    if (!parsed?.isPossible() || (nationality && parsed.countryCallingCode !== getCountryCallingCode(nationality))) {
      throw new UnprocessableEntityException('Enter a phone number with the calling code for the selected country');
    }
  }

  async createVisit(tenantId: string, input: CreateVisitInput, request?: { actor: string; key: string }, options: { preApproved?: boolean; actorId?: string } = {}): Promise<{ visit: Visit; qrToken: string; passes: { personIndex: number; name: string; visitorType: string; qrToken: string }[]; hostName: string; branchName: string; passEmailScheduled: boolean }> {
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
    const requestKey = request && createHash('sha256').update(JSON.stringify([tenantId, request.actor, request.key])).digest('hex');
    const bodyHash = requestKey && createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const { result, replay } = await this.ds.transaction(async (em) => {
      // Super Admin pre-registrations are pre-approved and name no host or approver: the Super Admin is the host,
      // and must confirm their own employee ID, which has to match their account.
      const host = options.preApproved
        ? await em.query(
          `SELECT u.id, u.full_name AS hostName, b.name AS branchName FROM users u JOIN branches b ON b.tenant_id = u.tenant_id
           WHERE u.id = ? AND u.tenant_id = ? AND b.id = ? AND u.is_active = TRUE AND UPPER(TRIM(u.employee_code)) = UPPER(TRIM(?))`,
          [options.actorId, tenantId, input.branchId, input.hostEmployeeId])
        : await em.query(
          `SELECT u.id, u.full_name AS hostName, b.name AS branchName FROM users u JOIN user_roles ur ON u.id = ur.user_id
           JOIN roles r ON r.id = ur.role_id JOIN branches b ON b.id = ur.branch_id
           WHERE u.id = ? AND u.tenant_id = ? AND b.id = ? AND b.tenant_id = ?
             AND r.code = 'HOST' AND u.is_active = TRUE AND UPPER(TRIM(u.employee_code)) = UPPER(?)`,
          [input.hostUserId, tenantId, input.branchId, tenantId, input.hostEmployeeId]);
      if (!host.length) throw new ForbiddenException(options.preApproved
        ? 'Enter your own employee ID exactly as it appears on your account'
        : 'Host employee ID does not match an active host at this branch');
      const hostUserId: string = host[0].id;
      const assignedApprover = options.preApproved ? undefined : input.assignedApproverId;
      const response = (visit: Visit) => {
        const companions = (typeof visit.companions === 'string' ? JSON.parse(visit.companions) : visit.companions ?? []) as { fullName: string; visitorType?: string }[];
        const passes = [
          { personIndex: 0, name: visit.submittedVisitor?.fullName ?? input.visitor.fullName, visitorType: visit.visitorType ?? 'General',
            qrToken: signPass(visit.id, visit.scheduledEnd, 0) },
          ...companions.map((person, index) => ({
            personIndex: index + 1, name: person.fullName, visitorType: person.visitorType ?? 'General',
            qrToken: signPass(visit.id, visit.scheduledEnd, index + 1),
          })),
        ];
        return { visit, qrToken: passes[0].qrToken, passes, hostName: host[0].hostName, branchName: host[0].branchName };
      };
      if (requestKey) {
        await em.query('INSERT INTO visit_create_requests (request_key, body_hash) VALUES (?,?) ON DUPLICATE KEY UPDATE request_key=request_key', [requestKey, bodyHash]);
        const [previous] = await em.query('SELECT body_hash, visit_id FROM visit_create_requests WHERE request_key=? FOR UPDATE', [requestKey]);
        if (previous.body_hash !== bodyHash) throw new UnprocessableEntityException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key reused with different payload' });
        if (previous.visit_id) {
          const visit = await em.findOneOrFail(Visit, { where: { id: previous.visit_id, tenantId }, lock: { mode: 'pessimistic_read' } });
          const [mail] = await em.query("SELECT 1 FROM notifications WHERE visit_id=? AND template IN ('VISITOR_PASS_pending','VISITOR_PASS_confirmed') LIMIT 1", [visit.id]);
          return { result: { ...response(visit), passEmailScheduled: Boolean(mail) }, replay: true };
        }
      }
      if (scheduledStart.getTime() < Math.floor(Date.now() / 60_000) * 60_000)
        throw new UnprocessableEntityException('Choose a visit start in the current minute or later');
      if (assignedApprover) {
        const [eligible] = await em.query(`SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id=u.id
          JOIN roles r ON r.id=ur.role_id WHERE u.id=? AND u.tenant_id=? AND u.is_active
          AND u.must_change_password=FALSE AND ur.branch_id=? AND r.code='APPROVER' FOR SHARE`,
        [assignedApprover, tenantId, input.branchId]);
        if (input.source !== 'PRE_REG' || assignedApprover === hostUserId || !eligible)
          throw new UnprocessableEntityException('Choose an active approver assigned to this branch');
      }
      const visitor = await this.resolveVisitor(tenantId, input.visitor, em);
      const screen = await this.screening.screen(tenantId, visitor);
      if (screen.matchType === 'BLACKLIST') throw new ConflictException({ code: 'VISITOR_BLACKLISTED', message: screen.detail });

      const visit = await em.save(Visit, {
        id: randomUUID(), tenantId, branchId: input.branchId, visitorId: visitor.id,
        hostUserId, purpose: input.meeting.category, visitorType: input.visitorType ?? 'General',
        meetingDetails: input.meeting, declaredGadgets: gadgets, source: input.source ?? 'WALK_IN',
        scheduledStart, scheduledEnd,
        submittedVisitor: { ...input.visitor }, visitorDivision: input.visitor.division ?? visitor.division,
        status: 'PENDING_APPROVAL', approvalPolicy: options.preApproved ? 'HOST_ONLY' : assignedApprover && input.approvalPolicy !== 'APPROVER_ONLY'
          ? 'HOST_THEN_APPROVER' : input.source !== 'PRE_REG' && input.approvalPolicy !== 'HOST_THEN_APPROVER'
          ? 'APPROVER_ONLY' : gadgets.length && !['HOST_THEN_APPROVER', 'APPROVER_ONLY'].includes(input.approvalPolicy ?? '')
          ? 'APPROVER_ONLY' : input.approvalPolicy ?? 'HOST_ONLY',
        vehicleNo: input.vehicleNo, companions: input.companions,
        noOfPersons: input.companions ? input.companions.length + 1 : input.noOfPersons ?? 1, recurrenceRule: input.recurrenceRule,
      });

      const companions = input.companions ?? [];
      if (companions.length) {
        await em.query('INSERT INTO visit_companions (visit_id, person_index, full_name, email, phone, nationality, visitor_type) VALUES ' +
          companions.map(() => '(?,?,?,?,?,?,?)').join(','), companions.flatMap(({ fullName, email, phone, nationality, visitorType }, index) =>
            [visit.id, index + 1, fullName, email, phone ?? null, nationality ?? null, visitorType]));
      }

      if (evidence.length) {
        await em.query('INSERT INTO visit_identity_evidence (visit_id, person_index, face, government_id, gadget_photo, archive_next_at) VALUES ' +
          evidence.map(() => '(?,?,?,?,?,IF(?,NOW(6),NULL))').join(','), evidence.flatMap((person, index) => [...evidenceRow(visit.id, index, person), Boolean(process.env.DOCUMENTS_BUCKET)]));
      }

      // Resolve approval plan; AUTO rules can approve immediately.
      const plan = options.preApproved ? { autoApproved: true, steps: [] }
        : await this.approvalPlan.build(visit, visitor, screen, em, assignedApprover, Boolean(assignedApprover && input.approvalPolicy === 'HOST_ONLY'));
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
      const passEmailScheduled = await recordVisitorPass(em, visit.id, visit.status === 'PENDING_APPROVAL' ? 'pending' : 'confirmed');
      if (requestKey) await em.query('UPDATE visit_create_requests SET visit_id=? WHERE request_key=?', [visit.id, requestKey]);
      return { result: { ...response(visit), passEmailScheduled }, replay: false };
    });
    if (replay) return result;
    await this.queue.enqueueScreening(result.visit.id).catch(() => undefined);
    return result;
  }
}
