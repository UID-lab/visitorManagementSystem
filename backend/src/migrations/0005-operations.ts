import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Operations1735689600004 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('presence', 'accounted_at')) {
      await db.query('ALTER TABLE presence ADD accounted_at DATETIME(6) NULL');
    }
    if (!await db.hasColumn('approval_steps', 'decided_by')) {
      await db.query('ALTER TABLE approval_steps ADD decided_by CHAR(36) NULL');
    }
    await db.query(`CREATE TABLE IF NOT EXISTS daily_report_deliveries (
      scope_key VARCHAR(64) NOT NULL, period_end DATE NOT NULL, PRIMARY KEY (scope_key, period_end)
    ) ENGINE=InnoDB`);
    await db.query(`INSERT INTO approval_steps (id, visit_id, seq, approver_role, status)
      SELECT UUID(), v.id, 1, 'APPROVER', 'PENDING' FROM visits v
      WHERE v.source='WALK_IN' AND v.status IN ('INVITED','APPROVED','PENDING_APPROVAL')
        AND NOT EXISTS (SELECT 1 FROM approval_steps s WHERE s.visit_id=v.id)`);
    await db.query(`UPDATE visits v JOIN approval_steps s ON s.visit_id=v.id AND s.status='PENDING'
      SET v.status='PENDING_APPROVAL', v.approval_policy='APPROVER_ONLY'
      WHERE v.source='WALK_IN' AND v.status IN ('INVITED','APPROVED')`);
  }

  async down(): Promise<void> {
    throw new Error('Forward-only migrations');
  }
}
