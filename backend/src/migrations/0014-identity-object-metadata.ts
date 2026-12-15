import type { MigrationInterface, QueryRunner } from 'typeorm';

export class IdentityObjectMetadata1735689600013 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('visit_identity_evidence', 'archive_next_at')) await db.query(`
      ALTER TABLE visit_identity_evidence
        ADD archive_next_at DATETIME(6) NULL,
        ADD archive_attempts INT UNSIGNED NOT NULL DEFAULT 0,
        ADD face_object_key VARCHAR(100) NULL,
        ADD government_object_key VARCHAR(100) NULL,
        ADD face_sha256 CHAR(64) NULL,
        ADD government_sha256 CHAR(64) NULL,
        ADD archived_at DATETIME(6) NULL,
        ADD INDEX ix_evidence_archive (archive_next_at, visit_id, person_index)
    `);
  }
  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
