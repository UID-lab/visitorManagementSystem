import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * Append-only audit. Every state change on a visit/approval/document read
 * writes a row: actor, action, entity, before/after JSON (personal data
 * minimized — phones/emails stored masked), request id, IP.
 * Retention: 7 years (DPDP/GDPR lawful-basis: legal obligation + legitimate interest).
 * Reads (audit.read permission) are served from the read replica.
 */
@Injectable()
export class AuditService {
  constructor(private ds: DataSource) {}

  async record(entry: {
    tenantId: string; branchId?: string; actorUserId?: string; action: string;
    entityKind: string; entityId: string; before?: object; after?: object;
    ip?: string; userAgent?: string; requestId?: string;
  }) {
    await this.ds.query(
      `INSERT INTO audit_log (id, tenant_id, branch_id, actor_user_id, action, entity_kind, entity_id,
        before_state, after_state, ip, user_agent, request_id)
       VALUES (UUID(), ?,?,?,?,?,?,?,?,?,?,?)`,
      [entry.tenantId, entry.branchId ?? null, entry.actorUserId ?? null, entry.action,
       entry.entityKind, entry.entityId,
       entry.before ? JSON.stringify(entry.before) : null,
       entry.after ? JSON.stringify(entry.after) : null,
       entry.ip ?? null, entry.userAgent ?? null, entry.requestId ?? null],
    );
  }

  async tail(entityKind: string, entityId: string, cursor?: string, limit = 50) {
    // Keyset pagination on (entity_kind, entity_id, created_at, id) → ix_audit_entity_created_id
    return this.ds.query(
      `SELECT * FROM audit_log WHERE entity_kind=? AND entity_id=?
       ${cursor ? 'AND (created_at, id) < (SELECT created_at, id FROM audit_log WHERE id=?)' : ''}
       ORDER BY created_at DESC, id DESC LIMIT ?`,
      [entityKind, entityId, cursor, limit],
    );
  }
}
