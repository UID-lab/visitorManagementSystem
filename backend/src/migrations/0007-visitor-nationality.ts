import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VisitorNationality1735689600006 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('visitors', 'nationality')) {
      await db.query('ALTER TABLE visitors ADD nationality CHAR(2) NULL');
    }
    const index = await db.query("SHOW INDEX FROM visits WHERE Key_name='ix_branch_checkout'");
    if (!index.length) {
      await db.query('CREATE INDEX ix_branch_checkout ON visits (branch_id, checked_out_at DESC, id)');
    }
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
