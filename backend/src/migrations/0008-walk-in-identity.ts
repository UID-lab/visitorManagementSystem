import type { MigrationInterface, QueryRunner } from 'typeorm';

export class WalkInIdentity1735689600007 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS visit_identity_evidence (
      visit_id CHAR(36) NOT NULL,
      person_index TINYINT UNSIGNED NOT NULL,
      face MEDIUMBLOB NOT NULL,
      government_id MEDIUMBLOB NOT NULL,
      PRIMARY KEY (visit_id, person_index),
      CONSTRAINT fk_identity_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);
    if (!(await db.query("SHOW INDEX FROM visits WHERE Key_name='ix_visit_directory'")).length) {
      await db.query('CREATE INDEX ix_visit_directory ON visits (tenant_id, branch_id, created_at DESC, id DESC)');
    }
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
