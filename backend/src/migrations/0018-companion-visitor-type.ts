import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CompanionVisitorType1735689600017 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasTable('visit_companions')) return;
    if (!await db.hasColumn('visit_companions', 'visitor_type')) {
      await db.query("ALTER TABLE visit_companions ADD visitor_type VARCHAR(32) NOT NULL DEFAULT 'General' AFTER nationality");
    }
    await db.query(`
      UPDATE visit_companions c
      JOIN visits v ON v.id = c.visit_id
      JOIN JSON_TABLE(COALESCE(v.group_companions, JSON_ARRAY()), '$[*]' COLUMNS (
        person_index FOR ORDINALITY,
        visitor_type VARCHAR(32) PATH '$.visitorType' NULL ON EMPTY
      )) roster ON roster.person_index = c.person_index
      SET c.visitor_type = COALESCE(NULLIF(roster.visitor_type, ''), 'General')
    `);
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
