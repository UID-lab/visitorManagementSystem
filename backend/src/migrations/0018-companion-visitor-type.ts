import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CompanionVisitorType1735689600017 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (await db.hasTable('visit_companions') && !await db.hasColumn('visit_companions', 'visitor_type')) {
      await db.query("ALTER TABLE visit_companions ADD visitor_type VARCHAR(32) NOT NULL DEFAULT 'General' AFTER nationality");
    }
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
