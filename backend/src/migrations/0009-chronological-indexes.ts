import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ChronologicalIndexes1735689600008 implements MigrationInterface {
  async up(db: QueryRunner) {
    const indexes = [
      ['users', 'ix_user_tenant_created', 'tenant_id, created_at DESC, id DESC'],
      ['visitors', 'ix_visitor_tenant_created', 'tenant_id, created_at DESC, id DESC'],
      ['visits', 'ix_visitor_branch_created', 'visitor_id, tenant_id, branch_id, created_at DESC, id DESC'],
      ['approval_steps', 'ix_approval_visit_decided', 'visit_id, decided_at DESC, id DESC'],
      ['audit_log', 'ix_audit_entity_created_id', 'entity_kind, entity_id, created_at DESC, id DESC'],
    ];
    for (const [table, name, columns] of indexes) {
      const existing = await db.query('SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?', [table, name]);
      if (!existing.length) await db.query(`CREATE INDEX ${name} ON ${table} (${columns})`);
    }
    const old = await db.query("SHOW INDEX FROM audit_log WHERE Key_name='ix_audit_entity'");
    if (old.length) await db.query('DROP INDEX ix_audit_entity ON audit_log');
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
