import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TenantBranding1735689600011 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS tenant_branding (
      tenant_id CHAR(36) PRIMARY KEY, revision CHAR(36) NOT NULL, settings JSON NOT NULL,
      updated_at DATETIME(6) NOT NULL, FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
