import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VisitWriteReceipts1735689600009 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS visit_create_requests (
      request_key CHAR(64) PRIMARY KEY,
      body_hash CHAR(64) NOT NULL,
      visit_id CHAR(36) NULL,
      CONSTRAINT fk_create_request_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);

    await db.query("DELETE p FROM presence p JOIN visits v ON v.id=p.visit_id WHERE v.status<>'CHECKED_IN'");
    await db.query(`INSERT INTO presence (visit_id, branch_id, visitor_id, visitor_name, host_name, badge_no, since)
      SELECT v.id, v.branch_id, v.visitor_id, vi.full_name, u.full_name, v.badge_no, v.checked_in_at
      FROM visits v JOIN visitors vi ON vi.id=v.visitor_id JOIN users u ON u.id=v.host_user_id
      LEFT JOIN presence p ON p.visit_id=v.id
      WHERE v.status='CHECKED_IN' AND v.checked_in_at IS NOT NULL AND p.visit_id IS NULL`);
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
