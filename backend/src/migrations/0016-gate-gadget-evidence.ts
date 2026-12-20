import type { MigrationInterface, QueryRunner } from 'typeorm';

export class GateGadgetEvidence1735689600015 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('visit_identity_evidence', 'gadget_photo')) {
      await db.query('ALTER TABLE visit_identity_evidence ADD gadget_photo MEDIUMBLOB NULL AFTER government_id');
    }
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
