import { evidenceRow, openEvidence } from '../visitors/evidence-crypto';
import { renderPrintBadge } from './print-badge';
import { DateTime } from 'luxon';
import { Injectable, ConflictException, ForbiddenException, GoneException, UnprocessableEntityException } from '@nestjs/common';
import { AuthedUser } from '../../common/auth.types';
import { assertResourcePermission } from '../../common/guards/permissions.guard';
import { DataSource } from 'typeorm';
import { redisClient } from '../../common/redis.module';
import { decodeIdentityImage } from '../visitors/identity-evidence';
import type { GadgetInput, IdentityEvidenceInput } from '../visitors/visit.dto';
import { recordVisitorPass } from '../queue/pass-email';
import { signPass, verifyPass } from './pass-token';
import { QueueProducer } from '../queue/queue.producer';

export interface CheckInResult {
  visitId: string; status: string; badgeNo: string;
  badgeHtml: string; hostNotified: boolean; qrToken?: string; passEmailScheduled?: boolean;
}

/**
 * Check-in/out (D4, D9). The synchronous path is:
 *   QR verify (stateless) → revocation check (Redis) → SELECT ... FOR UPDATE
 *   on the visit row → status/approval/blacklist guards → write checkin
 *   → upsert presence → queue notifications + badge.
 * The row lock serializes concurrent gate scans of the same QR; different
 * visitors never contend (different rows), which is what makes 500
 * concurrent check-ins a non-event.
 */
@Injectable()
export class CheckinService {
  constructor(private ds: DataSource, private queue: QueueProducer) {}

  async checkInByQr(qrToken: string, gateId: string, pin?: string, user?: AuthedUser, gadgets: GadgetInput[] = []): Promise<CheckInResult> {
    const parsed = verifyPass(qrToken);
    if (!parsed) throw new GoneException({ code: 'QR_INVALID_OR_EXPIRED', message: 'QR code is invalid or expired' });
    if (await redisClient.get(`qr:revoked:${parsed.visitId}`))
      throw new GoneException({ code: 'QR_REVOKED', message: 'This invite was cancelled' });
    return this.performCheckIn(parsed.visitId, gateId, pin, user, undefined, gadgets, parsed.personIndex);
  }

  async captureArrival(qrToken: string, gateId: string, user: AuthedUser, evidence: IdentityEvidenceInput[], gadgets: GadgetInput[] = []) {
    const pass = verifyPass(qrToken);
    if (!pass || await redisClient.get(`qr:revoked:${pass.visitId}`))
      throw new GoneException({ code: 'QR_INVALID_OR_EXPIRED', message: 'QR pass is invalid, expired, or revoked' });
    return this.performCheckIn(pass.visitId, gateId, undefined, user, evidence.map(({ face, governmentId, gadgetPhoto }) => ({
      face: decodeIdentityImage(face), governmentId: decodeIdentityImage(governmentId),
      gadgetPhoto: gadgetPhoto ? decodeIdentityImage(gadgetPhoto) : undefined,
    })), gadgets, pass.personIndex);
  }

  async review(qrToken: string, user: AuthedUser) {
    const parsed = verifyPass(qrToken);
    if (!parsed || await redisClient.get(`qr:revoked:${parsed.visitId}`))
      throw new GoneException({ code: 'QR_INVALID_OR_EXPIRED', message: 'QR pass is invalid, expired, or revoked' });
    const [record] = await this.ds.query(
      `SELECT v.id AS visitId, v.status, v.source, v.scheduled_start AS starts, v.scheduled_end AS ends,
              (SELECT COUNT(*) FROM visit_identity_evidence e WHERE e.visit_id=v.id) AS evidenceCount,
              v.tenant_id, v.branch_id, v.visitor_id, v.submitted_visitor AS submitted, v.meeting_details AS meeting, v.declared_gadgets AS gadgets,
              v.vehicle_no AS vehicleNo, v.group_companions AS companions, v.no_of_persons AS noOfPersons,
              v.approval_policy AS approvalPolicy, v.visitor_type AS visitorType,
              EXISTS (SELECT 1 FROM approval_steps s WHERE s.visit_id=v.id AND s.approver_role='APPROVER' AND s.status='APPROVED') AS branchApproved,
              vi.full_name AS fullName, vi.phone, vi.email, vi.company, vi.division, vi.nationality,
              u.full_name AS host, b.name AS branch
       FROM visits v JOIN visitors vi ON vi.id=v.visitor_id AND vi.tenant_id=v.tenant_id
       JOIN users u ON u.id=v.host_user_id JOIN branches b ON b.id=v.branch_id WHERE v.id=?`,
      [parsed.visitId],
    );
    if (!record) throw new GoneException('Visit no longer exists');
    assertResourcePermission(user, record.tenant_id, record.branch_id, 'checkin.execute');
    const submitted = typeof record.submitted === 'string' ? JSON.parse(record.submitted) : record.submitted;
    const fields = ['fullName', 'phone', 'email', 'company', 'division', 'nationality'].map(key => {
      const current: string | null = record[key] ?? null;
      const provided: string | null = submitted?.[key] ?? null;
      const normalize = (value: string | null) => value?.trim().toLocaleLowerCase() || '';
      return { key, submitted: provided, stored: current, match: submitted ? normalize(provided) === normalize(current) : null };
    });
    const history = await this.ds.query(
      `SELECT v.id, v.status, v.purpose, v.scheduled_start AS scheduledStart, v.checked_in_at AS checkedInAt,
              v.checked_out_at AS checkedOutAt, v.visitor_division AS division, u.full_name AS host
       FROM visits v JOIN users u ON u.id=v.host_user_id
       WHERE v.visitor_id=? AND v.tenant_id=? AND v.branch_id=? AND v.id<>?
       ORDER BY v.created_at DESC, v.id DESC LIMIT 50`,
      [record.visitor_id, record.tenant_id, record.branch_id, record.visitId],
    );
    const companionList = typeof record.companions === 'string' ? JSON.parse(record.companions) : record.companions ?? [];
    const scannedPerson = parsed.personIndex === 0
      ? { personIndex: 0, name: submitted?.fullName ?? record.fullName, visitorType: record.visitorType ?? 'General' }
      : { personIndex: parsed.personIndex, name: companionList[parsed.personIndex - 1]?.fullName ?? record.fullName,
          visitorType: companionList[parsed.personIndex - 1]?.visitorType ?? 'General' };
    return { visitId: record.visitId, status: record.status, source: record.source, evidenceCount: Number(record.evidenceCount), scannedPerson,
      identityMissing: record.source === 'WALK_IN' && Number(record.evidenceCount) !== Number(record.noOfPersons), host: record.host, branch: record.branch,
      vehicleNo: record.vehicleNo, noOfPersons: record.noOfPersons,
      companions: companionList,
      branchId: record.branch_id, starts: record.starts, ends: record.ends, approvalPolicy: record.approvalPolicy,
      branchApproved: Number(record.branchApproved) === 1, fields, history, meeting: record.meeting,
      gadgets: typeof record.gadgets === 'string' ? JSON.parse(record.gadgets) : record.gadgets ?? [] };
  }

  async performCheckIn(visitId: string, gateId: string, pin?: string, user?: AuthedUser,
    arrival?: { face: Buffer; governmentId: Buffer; gadgetPhoto?: Buffer }[], gadgets: GadgetInput[] = [], personIndex = 0): Promise<CheckInResult> {
    return this.ds.transaction(async (em) => {
      const rows = await em.query(
        `SELECT v.id, v.status, v.source, v.scheduled_end, v.no_of_persons, v.badge_no, v.group_companions, v.visitor_type AS visitor_type,
                JSON_LENGTH(COALESCE(v.group_companions, JSON_ARRAY())) AS group_companion_count,
                v.declared_gadgets AS declared_gadgets,
                COALESCE(v.submitted_visitor->>'$.email',vi.email) AS visitor_email,
                EXISTS (SELECT 1 FROM approval_steps s WHERE s.visit_id=v.id AND s.approver_role='APPROVER' AND s.status='APPROVED') AS branch_approved,
                EXISTS (SELECT 1 FROM approval_steps s WHERE s.visit_id=v.id AND s.status IN ('PENDING','REJECTED')) AS group_has_unapproved_step, v.approval_policy, v.tenant_id, v.branch_id, v.visitor_id, v.host_user_id,
                vi.is_blacklisted, vi.blacklist_until,
                COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS full_name,
                COALESCE(v.submitted_visitor->>'$.company',vi.company) AS company,
                u.full_name AS host_name, b.emergency_mode, b.name AS branch_name
         FROM visits v
         JOIN visitors vi ON vi.id = v.visitor_id
         JOIN users u ON u.id = v.host_user_id
         JOIN branches b ON b.id = v.branch_id
         WHERE v.id = ? FOR UPDATE OF v`,
        [visitId],
      );
      const v = rows[0];
      if (!v) throw new ConflictException({ code: 'VISIT_NOT_FOUND', message: 'No such visit' });
      if (user) {
        assertResourcePermission(user, v.tenant_id, v.branch_id, 'checkin.execute');
        const gates = await em.query('SELECT id FROM gates WHERE id=? AND branch_id=? AND is_active=TRUE', [gateId, v.branch_id]);
        if (!gates.length) throw new ForbiddenException('Gate is outside the visit branch or inactive');
      }
      if (v.is_blacklisted && (!v.blacklist_until || new Date(v.blacklist_until) > new Date())) throw new ForbiddenException({ code: 'VISITOR_BLACKLISTED', message: 'Blacklisted visitor' });
      if (!Number.isInteger(personIndex) || personIndex < 0 || personIndex >= Number(v.no_of_persons))
        throw new ForbiddenException({ code: 'QR_INVALID_OR_EXPIRED', message: 'QR pass does not belong to a visitor in this booking' });
      if (arrival && (v.source !== 'PRE_REG' || !user))
        throw new ForbiddenException('Gate capture is available only for pre-registered visits');
      const allowedStatuses = arrival ? ['PENDING_APPROVAL', 'APPROVED', 'INVITED'] : ['APPROVED', 'INVITED'];
      const groupRequiresBranchApproval = Number(v.group_companion_count) > 0 &&
        (Number(v.group_has_unapproved_step) === 1 ||
          (['HOST_THEN_APPROVER', 'APPROVER_ONLY'].includes(v.approval_policy) && !Number(v.branch_approved)));
      if (!allowedStatuses.includes(v.status) || (v.source === 'WALK_IN' && !Number(v.branch_approved)) || groupRequiresBranchApproval)
        throw new ForbiddenException({ code: 'VISIT_NOT_APPROVED', message: `Visit status is ${v.status}` });
      if (v.source === 'WALK_IN') {
        const [evidence] = await em.query(
          'SELECT (SELECT COUNT(*) FROM visit_identity_evidence e WHERE e.visit_id=v.id) AS evidenceCount, v.no_of_persons AS persons FROM visits v WHERE v.id=?',
          [visitId],
        );
        if (Number(evidence.evidenceCount) !== Number(evidence.persons))
          throw new ForbiddenException({ code: 'IDENTITY_EVIDENCE_REQUIRED', message: 'A face photo and government ID are required for every walk-in visitor' });
      }
      if (new Date(v.scheduled_end).getTime() + 6 * 3600e3 < Date.now())
        throw new GoneException({ code: 'VISIT_EXPIRED', message: 'Scheduled window has passed' });

      if (arrival) {
        if (!v.visitor_email?.trim()) throw new UnprocessableEntityException('Visitor email is required before entry');
        if (!arrival.length || arrival.length !== Number(v.no_of_persons))
          throw new UnprocessableEntityException('Capture a face photo and government ID for every visitor in the booking');
        await em.query('INSERT INTO visit_identity_evidence (visit_id, person_index, face, government_id, gadget_photo, archive_next_at) VALUES ' +
          arrival.map(() => '(?,?,?,?,?,IF(?,NOW(6),NULL))').join(','), arrival.flatMap((person, index) => [...evidenceRow(visitId, index, person), Boolean(process.env.DOCUMENTS_BUCKET)]));
        await em.query(`UPDATE approval_steps SET status='SKIPPED', decided_at=NOW(6), decided_by=?,
          comment='Entry verified by gate staff' WHERE visit_id=? AND status='PENDING'`, [user!.userId, visitId]);
        await em.query(`INSERT INTO audit_log (id,tenant_id,branch_id,actor_user_id,action,entity_kind,entity_id)
          VALUES (UUID(),?,?,?,'PRE_REG_GATE_VERIFIED','VISIT',?)`, [v.tenant_id, v.branch_id, user!.userId, visitId]);
      }

      if (gadgets.length) {
        const existing = typeof v.declared_gadgets === 'string'
          ? JSON.parse(v.declared_gadgets) as GadgetInput[]
          : (v.declared_gadgets ?? []) as GadgetInput[];
        const allGadgets = [...existing, ...gadgets.map(gadget => ({
          ...gadget,
          personIndex: gadget.personIndex ?? 0,
          name: gadget.name.trim(),
          serialNumber: gadget.serialNumber.trim(),
        }))];
        const perPerson = new Map<number, number>();
        for (const gadget of allGadgets) {
          const person = gadget.personIndex ?? 0;
          perPerson.set(person, (perPerson.get(person) ?? 0) + 1);
          if (perPerson.get(person)! > 6)
            throw new UnprocessableEntityException('At most six gadgets can be recorded for each visitor');
        }
        const serials = new Set(allGadgets.map(gadget => gadget.serialNumber.toLowerCase()));
        if (serials.size !== allGadgets.length) throw new UnprocessableEntityException('Gadget serial numbers must be unique');
        for (const gadget of gadgets) {
          if (gadget.personIndex !== undefined && (gadget.personIndex < 0 || gadget.personIndex >= Number(v.no_of_persons)))
            throw new UnprocessableEntityException('Gadget visitor index is outside this visit group');
          if (!gadget.picture) continue;
          const [format, encoded] = gadget.picture.split(',');
          const bytes = Buffer.from(encoded ?? '', 'base64');
          const valid = format === 'data:image/png;base64' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
            : format === 'data:image/jpeg;base64' ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
            : format === 'data:image/webp;base64' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
          if (!valid || bytes.length > 36_000) throw new UnprocessableEntityException('Invalid gadget image');
        }
        await em.query('UPDATE visits SET declared_gadgets=? WHERE id=?', [JSON.stringify(allGadgets), visitId]);
        await em.query(`INSERT INTO audit_log (id,tenant_id,branch_id,actor_user_id,action,entity_kind,entity_id)
          VALUES (UUID(),?,?,?,'GADGETS_CAPTURED_AT_GATE','VISIT',?)`, [v.tenant_id, v.branch_id, user?.userId ?? null, visitId]);
      }

      const badgeNo = v.badge_no ?? `${v.tenant_id.slice(0, 4).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
      await em.query(
        `UPDATE visits SET status='CHECKED_IN', checked_in_at=NOW(6), checked_in_gate=?, badge_no=? WHERE id=?`,
        [gateId, badgeNo, visitId],
      );
      await em.query(
        `INSERT INTO presence (visit_id, branch_id, visitor_id, visitor_name, host_name, badge_no, since)
         VALUES (?,?,?,?,?,?,NOW(6))
         ON DUPLICATE KEY UPDATE since=VALUES(since)`,
        [visitId, v.branch_id, v.visitor_id, v.full_name, v.host_name, badgeNo],
      );
      const expires = new Date(v.scheduled_end);
      const qrToken = signPass(visitId, expires, personIndex);
      const person = await this.personFor(em, v, personIndex);
      const [faceEvidence] = await em.query('SELECT face FROM visit_identity_evidence WHERE visit_id=? AND person_index=?', [visitId, personIndex]);
      const facePhoto = faceEvidence?.face
        ? `data:image/jpeg;base64,${openEvidence(Buffer.from(faceEvidence.face), visitId, personIndex, 'face').toString('base64')}` : undefined;
      const personBadgeNo = personIndex === 0 ? badgeNo : `${badgeNo}-${personIndex + 1}`;
      const badgeHtml = await renderPrintBadge({
        name: person.name, company: v.company, visitorType: person.visitorType, host: v.host_name, branch: v.branch_name,
        badgeNo: personBadgeNo, visitId, expires, qrToken, facePhoto,
      });
      const pass = arrival ? { qrToken, passEmailScheduled: await recordVisitorPass(em, visitId, 'active') } : {};
      await this.queue.enqueueCheckInNotification(visitId, em);
      return { ...pass, visitId, status: 'CHECKED_IN', badgeNo: personBadgeNo, badgeHtml, hostNotified: true };
    });
  }


  private async personFor(em: { query: (sql: string, params?: unknown[]) => Promise<any[]> }, v: any, personIndex: number) {
    if (personIndex === 0) return { name: v.full_name, visitorType: v.visitor_type ?? 'General' };
    const [row] = await em.query(
      'SELECT full_name AS fullName, visitor_type AS visitorType FROM visit_companions WHERE visit_id=? AND person_index=?',
      [v.id, personIndex]);
    if (row?.fullName) return { name: row.fullName, visitorType: row.visitorType ?? 'General' };
    const companions = typeof v.group_companions === 'string' ? JSON.parse(v.group_companions) : v.group_companions ?? [];
    const person = companions[personIndex - 1];
    return { name: person?.fullName ?? v.full_name, visitorType: person?.visitorType ?? 'General' };
  }

  /** Print a person's pass after QR verification and approval, without checking in. */
  async printPass(qrToken: string, gateId: string, user: AuthedUser, personIndex?: number, facePhoto?: string) {
    const parsed = verifyPass(qrToken);
    if (!parsed || await redisClient.get(`qr:revoked:${parsed.visitId}`))
      throw new GoneException({ code: 'QR_INVALID_OR_EXPIRED', message: 'QR pass is invalid, expired, or revoked' });
    const targetPerson = personIndex ?? parsed.personIndex;
    if (facePhoto && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(facePhoto))
      throw new UnprocessableEntityException('Invalid face photo');
    return this.ds.transaction(async (em) => {
      const [v] = await em.query(
        `SELECT v.id, v.status, v.source, v.scheduled_end, v.no_of_persons, v.badge_no, v.group_companions,
                v.visitor_type AS visitor_type,
                JSON_LENGTH(COALESCE(v.group_companions, JSON_ARRAY())) AS group_companion_count,
                EXISTS (SELECT 1 FROM approval_steps s WHERE s.visit_id=v.id AND s.approver_role='APPROVER' AND s.status='APPROVED') AS branch_approved,
                EXISTS (SELECT 1 FROM approval_steps s WHERE s.visit_id=v.id AND s.status IN ('PENDING','REJECTED')) AS group_has_unapproved_step,
                v.approval_policy, v.tenant_id, v.branch_id,
                vi.is_blacklisted, vi.blacklist_until,
                COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS full_name,
                COALESCE(v.submitted_visitor->>'$.company',vi.company) AS company,
                u.full_name AS host_name, b.name AS branch_name
         FROM visits v JOIN visitors vi ON vi.id=v.visitor_id
         JOIN users u ON u.id=v.host_user_id JOIN branches b ON b.id=v.branch_id
         WHERE v.id=? FOR UPDATE OF v`, [parsed.visitId]);
      if (!v) throw new ConflictException({ code: 'VISIT_NOT_FOUND', message: 'No such visit' });
      assertResourcePermission(user, v.tenant_id, v.branch_id, 'checkin.execute');
      const gates = await em.query('SELECT id FROM gates WHERE id=? AND branch_id=? AND is_active=TRUE', [gateId, v.branch_id]);
      if (!gates.length) throw new ForbiddenException('Gate is outside the visit branch or inactive');
      if (!Number.isInteger(targetPerson) || targetPerson < 0 || targetPerson >= Number(v.no_of_persons))
        throw new ForbiddenException({ code: 'QR_INVALID_OR_EXPIRED', message: 'QR pass does not belong to a visitor in this booking' });
      if (v.is_blacklisted && (!v.blacklist_until || new Date(v.blacklist_until) > new Date()))
        throw new ForbiddenException({ code: 'VISITOR_BLACKLISTED', message: 'Blacklisted visitor' });
      const groupBlocked = Number(v.group_companion_count) > 0 &&
        (Number(v.group_has_unapproved_step) === 1 ||
          (['HOST_THEN_APPROVER', 'APPROVER_ONLY'].includes(v.approval_policy) && !Number(v.branch_approved)));
      if (!['APPROVED', 'INVITED', 'CHECKED_IN'].includes(v.status) ||
          (v.source === 'WALK_IN' && !Number(v.branch_approved)) || groupBlocked)
        throw new ForbiddenException({ code: 'VISIT_NOT_APPROVED', message: `Visit status is ${v.status}` });
      if (new Date(v.scheduled_end).getTime() + 6 * 3600e3 < Date.now())
        throw new GoneException({ code: 'VISIT_EXPIRED', message: 'Scheduled window has passed' });
      let badgeNo = v.badge_no;
      if (!badgeNo) {
        badgeNo = `${v.tenant_id.slice(0, 4).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
        await em.query('UPDATE visits SET badge_no=? WHERE id=?', [badgeNo, v.id]);
      }
      const person = await this.personFor(em, v, targetPerson);
      const [faceEvidence] = await em.query(
        'SELECT face FROM visit_identity_evidence WHERE visit_id=? AND person_index=?', [v.id, targetPerson]);
      const storedFace = faceEvidence?.face
        ? `data:image/jpeg;base64,${openEvidence(Buffer.from(faceEvidence.face), v.id, targetPerson, 'face').toString('base64')}` : undefined;
      const personBadgeNo = targetPerson === 0 ? badgeNo : `${badgeNo}-${targetPerson + 1}`;
      const badgeHtml = await renderPrintBadge({
        name: person.name, company: v.company, visitorType: person.visitorType, host: v.host_name, branch: v.branch_name,
        badgeNo: personBadgeNo, visitId: v.id, expires: new Date(v.scheduled_end),
        qrToken: signPass(v.id, new Date(v.scheduled_end), targetPerson), facePhoto: storedFace ?? facePhoto,
      });
      await em.query(`INSERT INTO audit_log (id,tenant_id,branch_id,actor_user_id,action,entity_kind,entity_id)
        VALUES (UUID(),?,?,?,'PASS_PRINTED','VISIT',?)`, [v.tenant_id, v.branch_id, user.userId, v.id]);
      return { visitId: v.id, personIndex: targetPerson, badgeNo: personBadgeNo, badgeHtml };
    });
  }

  async checkOut(visitId: string, user?: AuthedUser): Promise<CheckInResult> {
    return this.ds.transaction(async (em) => {
      const v = (await em.query(`SELECT status, branch_id, badge_no, tenant_id FROM visits WHERE id=? FOR UPDATE`, [visitId]))[0];
      if (!v) throw new ConflictException('No such visit');
      if (user) assertResourcePermission(user, v.tenant_id, v.branch_id, 'checkout.execute');
      if (v.status !== 'CHECKED_IN') throw new ConflictException({ code: 'NOT_CHECKED_IN', message: 'Visitor is not checked in' });
      await em.query(`UPDATE visits SET status='CHECKED_OUT', checked_out_at=NOW(6) WHERE id=?`, [visitId]);
      await em.query(`DELETE FROM presence WHERE visit_id=?`, [visitId]);
      await this.queue.enqueueCheckOutNotification(visitId, em);
      return { visitId, status: 'CHECKED_OUT', badgeNo: v.badge_no, badgeHtml: '', hostNotified: true };
    });
  }

  async rollCall(branchId: string, tenantId: string, division?: string) {
    const rows = await this.ds.query(
      `SELECT p.visit_id, p.visitor_name, p.host_name, p.badge_no, p.since,
              v.visitor_division AS division, v.source AS source, p.accounted_at IS NOT NULL AS accounted,
              v.no_of_persons AS persons, vi.company
       FROM presence p JOIN branches b ON b.id = p.branch_id JOIN visits v ON v.id=p.visit_id
       JOIN visitors vi ON vi.id=v.visitor_id AND vi.tenant_id=v.tenant_id
       WHERE p.branch_id = ? AND b.tenant_id = ? ${division ? 'AND v.visitor_division = ?' : ''} ORDER BY p.since DESC, p.visit_id DESC`,
      division ? [branchId, tenantId, division] : [branchId, tenantId],
    );
    return rows.map((row: { accounted: string | number }) => ({ ...row, accounted: Number(row.accounted) }));
  }

  async departures(branchId: string, tenantId: string) {
    const start = DateTime.now().setZone('Asia/Kolkata').startOf('day');
    return this.ds.query(
      `SELECT v.id AS visit_id, vi.full_name AS visitor_name, h.full_name AS host_name,
       v.badge_no, v.checked_in_at AS since, v.checked_out_at AS checkedOutAt, v.visitor_division AS division,
       v.source AS source, v.no_of_persons AS persons, vi.company
       FROM visits v JOIN visitors vi ON vi.id=v.visitor_id AND vi.tenant_id=v.tenant_id
       JOIN users h ON h.id=v.host_user_id AND h.tenant_id=v.tenant_id
       WHERE v.tenant_id=? AND v.branch_id=? AND v.status='CHECKED_OUT'
         AND v.checked_out_at>=? AND v.checked_out_at<?
       ORDER BY v.checked_out_at DESC, v.id DESC LIMIT 50`,
      [tenantId, branchId, start.toJSDate(), start.plus({ days: 1 }).toJSDate()],
    );
  }

  async markAccounted(branchId: string, visitId: string, user: AuthedUser, accounted: boolean) {
    assertResourcePermission(user, user.tenantId, branchId, 'branch.emergency.set');
    const result = await this.ds.query(
      `UPDATE presence p JOIN visits v ON v.id=p.visit_id
       SET p.accounted_at=IF(?, COALESCE(p.accounted_at, NOW(6)), NULL)
       WHERE p.branch_id=? AND p.visit_id=? AND v.tenant_id=?`,
      [accounted, branchId, visitId, user.tenantId],
    );
    if (!result.affectedRows) throw new ConflictException('This visit is no longer inside the branch');
    return { accounted };
  }
}
