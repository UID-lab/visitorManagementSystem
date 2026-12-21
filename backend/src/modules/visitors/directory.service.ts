import { openEvidence, type EvidenceKind } from './evidence-crypto';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthedUser } from '../../common/auth.types';
import { assertResourcePermission } from '../../common/guards/permissions.guard';
import { ROLE_PERMISSIONS } from '../../common/redis.module';
import { AuditService } from '../audit/audit.service';
import { isAssignee, priorUnresolved, type StepScope } from '../approvals/pending-step';

const directoryStatuses = ['INVITED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CHECKED_IN', 'CHECKED_OUT', 'EXPIRED', 'CANCELLED'];

@Injectable()
export class DirectoryService {
  constructor(private ds: DataSource, private audit: AuditService) {}

  async returningProfile(user: AuthedUser, branchId: string, email: string) {
    assertResourcePermission(user, user.tenantId, branchId, 'visit.pre_register');
    const [profile] = await this.ds.query(`SELECT COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS fullName,
      COALESCE(v.submitted_visitor->>'$.phone',vi.phone) AS phone,
      COALESCE(v.submitted_visitor->>'$.company',vi.company) AS company,
      COALESCE(v.submitted_visitor->>'$.nationality',vi.nationality) AS nationality,
      v.visitor_division AS division
      FROM visits v JOIN visitors vi ON vi.id=v.visitor_id AND vi.tenant_id=v.tenant_id
      WHERE v.tenant_id=? AND v.branch_id=? AND COALESCE(v.submitted_visitor->>'$.email',vi.email)=?
      ORDER BY v.created_at DESC,v.id DESC LIMIT 1`, [user.tenantId, branchId, email.trim().toLowerCase()]);
    return { profile: profile ?? null };
  }

  async list(user: AuthedUser, branchId: string, rawPage = '1', search = '', status = '') {
    const page = Number(rawPage);
    if (typeof branchId !== 'string' || !branchId || typeof search !== 'string' || typeof status !== 'string' ||
        !Number.isInteger(page) || page < 1 || page > 10000 || search.length > 120 ||
        (status && !directoryStatuses.includes(status))) throw new BadRequestException('Invalid visitor directory filters');
    assertResourcePermission(user, user.tenantId, branchId, 'visitor.directory');
    const pageSize = 12;
    const term = search.trim();
    const from = `FROM visits v JOIN visitors vi ON vi.id=v.visitor_id AND vi.tenant_id=v.tenant_id
      JOIN users u ON u.id=v.host_user_id AND u.tenant_id=v.tenant_id
      WHERE v.tenant_id=? AND v.branch_id=? ${status ? 'AND v.status=?' : ''}
      ${term ? 'AND (LOCATE(?,vi.full_name)>0 OR LOCATE(?,vi.company)>0 OR LOCATE(?,u.full_name)>0 OR LOCATE(?,v.badge_no)>0)' : ''}`;
    const args = [user.tenantId, branchId, ...(status ? [status] : []), ...(term ? Array(4).fill(term) : [])];
    const [counts] = await this.ds.query(`SELECT COUNT(*) AS total,
      SUM(v.status='CHECKED_IN') AS inside, SUM(v.status='APPROVED') AS approved,
      SUM(v.status='INVITED') AS invited ${from}`, args);
    const rows = await this.ds.query(`SELECT v.id, v.source, v.status, v.visitor_type AS visitorType, COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS visitor, vi.company, vi.phone, COALESCE(v.submitted_visitor->>'$.email',vi.email) AS email,
      vi.nationality, v.visitor_division AS division, u.full_name AS host, v.badge_no AS badgeNo,
      v.scheduled_start AS starts, v.checked_in_at AS checkedInAt, v.checked_out_at AS checkedOutAt,
      v.meeting_details AS meeting, v.vehicle_no AS vehicleNo, v.group_companions AS companions,
      v.declared_gadgets AS gadgets, JSON_LENGTH(v.declared_gadgets) AS gadgetCount,
      JSON_EXTRACT(v.declared_gadgets, '$[*].name') AS gadgetNames,
      (SELECT COUNT(*) FROM visit_identity_evidence e WHERE e.visit_id=v.id) AS evidenceCount
      ${from} ORDER BY v.created_at DESC, v.id DESC LIMIT ? OFFSET ?`, [...args, pageSize, (page - 1) * pageSize]);
    return { page, pageSize, total: Number(counts.total), inside: Number(counts.inside), approved: Number(counts.approved),
      invited: Number(counts.invited), rows: rows.map(({ gadgetCount, gadgetNames, gadgets, ...row }: {
        evidenceCount: number | string; gadgetCount: number | string | null; gadgetNames: string[] | string | null;
        gadgets: unknown[] | string | null;
      }) => ({
        ...row, evidenceCount: Number(row.evidenceCount), gadgetCount: gadgetCount == null ? null : Number(gadgetCount),
        gadgetNames: typeof gadgetNames === 'string' ? JSON.parse(gadgetNames) : gadgetNames ?? [],
        gadgets: typeof gadgets === 'string' ? JSON.parse(gadgets) : gadgets ?? [],
      })) };
  }

  async image(user: AuthedUser, id: string, personIndex: number, kind: string) {
    if (!Number.isInteger(personIndex) || personIndex < 0 || personIndex > 49 ||
        !['face', 'government-id'].includes(kind)) throw new BadRequestException('Invalid identity image');
    const [visit] = await this.ds.query('SELECT branch_id, tenant_id FROM visits WHERE tenant_id=? AND id=?', [user.tenantId, id]);
    if (!visit) throw new NotFoundException('Visit not found');
    const mayBrowse = user.roles.some(role => role.roleCode === 'SUPER_ADMIN' ||
      (role.branchId === visit.branch_id && ROLE_PERMISSIONS[role.roleCode]?.includes('visitor.directory')));
    if (!mayBrowse) {
      const steps: StepScope[] = await this.ds.query(`SELECT v.tenant_id, v.branch_id, v.source, s.approver_role, s.approver_user_id
        FROM approval_steps s JOIN visits v ON v.id=s.visit_id
        WHERE s.visit_id=? AND s.status='PENDING' AND v.status='PENDING_APPROVAL' AND NOT (${priorUnresolved})`, [id]);
      if (!steps.some(step => isAssignee(step, user))) throw new ForbiddenException('Identity images are outside your review scope');
    }
    const [image] = await this.ds.query(`SELECT ${kind === 'face' ? 'face' : 'government_id'} AS bytes,
      IF(archived_at IS NULL, NULL, ${kind === 'face' ? 'face_object_key' : 'government_object_key'}) AS objectKey
      FROM visit_identity_evidence WHERE visit_id=? AND person_index=?`, [id, personIndex]);
    if (!image) throw new NotFoundException('Identity image not found');
    await this.audit.record({ tenantId: user.tenantId, branchId: visit.branch_id, actorUserId: user.userId,
      action: 'VISIT_IDENTITY_READ', entityKind: 'VISIT', entityId: id, after: { personIndex, kind } });
    return { objectKey: image.objectKey as string | null, bytes: openEvidence(image.bytes as Buffer, id, personIndex, kind as EvidenceKind) };
  }
}
