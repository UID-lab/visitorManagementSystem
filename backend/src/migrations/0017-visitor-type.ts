import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VisitorType1735689600016 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('visits', 'visitor_type')) {
      await db.query("ALTER TABLE visits ADD visitor_type VARCHAR(32) NOT NULL DEFAULT 'General' AFTER purpose");
    }
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
