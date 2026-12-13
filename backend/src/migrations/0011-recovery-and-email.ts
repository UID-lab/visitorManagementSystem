import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RecoveryAndEmail1735689600010 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('users', 'must_change_password'))
      await db.query('ALTER TABLE users ADD must_change_password BOOLEAN NOT NULL DEFAULT FALSE');
    const indexes = await db.query("SHOW INDEX FROM users WHERE Key_name='ix_users_login_email'");
    if (!indexes.length) await db.query('CREATE INDEX ix_users_login_email ON users (email, is_active, id)');
    await db.query(`CREATE TABLE IF NOT EXISTS password_reset_requests (
      id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL UNIQUE,
      status ENUM('PENDING_ADMIN_REVIEW','ISSUED','COMPLETED') NOT NULL,
      token_hash CHAR(64) NULL UNIQUE, expires_at DATETIME(6) NULL,
      requested_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);
    if (!await db.hasColumn('visitors', 'legacy_email_missing'))
      await db.query('ALTER TABLE visitors ADD legacy_email_missing BOOLEAN NOT NULL DEFAULT FALSE');
    await db.query("UPDATE visitors SET legacy_email_missing=TRUE WHERE email IS NULL OR TRIM(email)=''");
    const constraints = await db.query("SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='visitors' AND CONSTRAINT_NAME='chk_visitor_email_required'");
    if (!constraints.length) await db.query(`ALTER TABLE visitors ADD CONSTRAINT chk_visitor_email_required
      CHECK (legacy_email_missing OR (email IS NOT NULL AND TRIM(email)<>''))`);

  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
