import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VisitEntryDetails1735689600002 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('visits', 'meeting_details')) {
      await db.query('ALTER TABLE visits ADD meeting_details JSON NULL');
    }
    if (!await db.hasColumn('visits', 'declared_gadgets')) {
      await db.query('ALTER TABLE visits ADD declared_gadgets JSON NULL');
    }
    await db.query("UPDATE visits SET meeting_details=JSON_OBJECT('category', purpose) WHERE meeting_details IS NULL");
  }

  async down(): Promise<void> {
    throw new Error('Forward-only migrations');
  }
}
