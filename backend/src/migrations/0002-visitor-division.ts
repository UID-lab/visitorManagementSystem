import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VisitorDivision1735689600001 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    if (!await db.hasColumn('visitors', 'division')) {
      await db.query('ALTER TABLE visitors ADD division VARCHAR(120) NULL');
    }
    if (!await db.hasColumn('visits', 'submitted_visitor')) {
      await db.query('ALTER TABLE visits ADD submitted_visitor JSON NULL');
    }
    if (!await db.hasColumn('visits', 'visitor_division')) {
      await db.query('ALTER TABLE visits ADD visitor_division VARCHAR(120) NULL, ADD INDEX ix_visit_division_report (tenant_id, branch_id, visitor_division, scheduled_start)');
    }
    await db.query(`CREATE TABLE IF NOT EXISTS weekly_report_deliveries (
      branch_id CHAR(36) NOT NULL,
      period_end DATE NOT NULL,
      sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (branch_id, period_end)
    ) ENGINE=InnoDB`);
  }

  async down(): Promise<void> {
    throw new Error('Forward-only migrations');
  }
}
