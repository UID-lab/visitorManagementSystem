import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VisitCompanions1735689600012 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS visit_companions (
  visit_id CHAR(36) NOT NULL,
  person_index TINYINT UNSIGNED NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NULL,
  phone VARCHAR(24) NULL,
  nationality CHAR(2) NULL,
  PRIMARY KEY (visit_id, person_index),
  CONSTRAINT fk_companion_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB`);
    await db.query(`
      INSERT INTO visit_companions (visit_id, person_index, full_name, email, phone, nationality)
      SELECT v.id, roster.person_index, roster.full_name, roster.email, roster.phone, roster.nationality
      FROM visits v
      CROSS JOIN JSON_TABLE(COALESCE(v.group_companions, JSON_ARRAY()), '$[*]' COLUMNS (
        person_index FOR ORDINALITY,
        full_name VARCHAR(120) PATH '$.fullName',
        email VARCHAR(255) PATH '$.email',
        phone VARCHAR(24) PATH '$.phone',
        nationality CHAR(2) PATH '$.nationality'
      )) AS roster
      WHERE roster.full_name IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM visit_companions c WHERE c.visit_id = v.id AND c.person_index = roster.person_index
      )
    `);
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
