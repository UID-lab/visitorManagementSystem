import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EmployeeDirectory1735689600005 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasColumn('users', 'department_id')) {
      await db.query(`ALTER TABLE users ADD department_id CHAR(36) NULL,
        ADD CONSTRAINT fk_user_department FOREIGN KEY (department_id) REFERENCES departments(id)`);
    }
    if (!await db.hasColumn('users', 'auth_version')) {
      await db.query('ALTER TABLE users ADD auth_version INT UNSIGNED NOT NULL DEFAULT 0');
    }
    const index = await db.query("SHOW INDEX FROM users WHERE Key_name='uq_tenant_employee_code'");
    if (!index.length) {
      await db.query('CREATE UNIQUE INDEX uq_tenant_employee_code ON users (tenant_id, employee_code)');
    }
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
