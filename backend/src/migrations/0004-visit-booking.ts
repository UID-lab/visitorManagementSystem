import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VisitBooking1735689600003 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('visits', 'vehicle_no')) {
      await db.query('ALTER TABLE visits ADD vehicle_no VARCHAR(24) NULL');
    }
    if (!await db.hasColumn('visits', 'group_companions')) {
      await db.query('ALTER TABLE visits ADD group_companions JSON NULL');
    }
    if (!await db.hasColumn('approval_steps', 'reminded_at')) {
      await db.query('ALTER TABLE approval_steps ADD reminded_at DATETIME(6) NULL');
    }
  }

  async down(): Promise<void> {
    throw new Error('Forward-only migrations');
  }
}
