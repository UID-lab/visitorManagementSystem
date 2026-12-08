import { MigrationInterface, QueryRunner } from 'typeorm';
import { readFileSync } from 'fs';

/**
 * Migration 0001 — baseline schema.
 * Applies db/schema.sql (idempotent DDL) so CI/testcontainers can stand up a
 * database from migrations alone. Every later migration is forward-only;
 * rollbacks are new "undo" migrations if ever needed (forward-only policy).
 */
export class Init0001 implements MigrationInterface {
  name = 'Init0001';

  async up(qr: QueryRunner): Promise<void> {
    const ddl = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
    for (const stmt of ddl.split(/;\s*\n(?=[A-Z])/)) {
      const s = stmt.trim();
      if (s) await qr.query(s);
    }
    await this.seedRbac(qr);
  }

  private async seedRbac(qr: QueryRunner) {
    const roles = [
      ['SUPER_ADMIN', 'Super Admin', 'GLOBAL'],
      ['BRANCH_ADMIN', 'Branch Admin', 'BRANCH'],
      ['APPROVER', 'Approver', 'BRANCH'],
      ['SECURITY', 'Security', 'BRANCH'],
      ['RECEPTION', 'Reception', 'BRANCH'],
      ['HOST', 'Host / Employee', 'BRANCH'],
    ];
    for (const [code, name, scope] of roles)
      await qr.query(`INSERT INTO roles (id, code, name, scope_kind) VALUES (UUID(), ?, ?, ?)`, [code, name, scope]);

    const perms = ['visit.create', 'visit.read', 'visit.update', 'visit.approve', 'visitor.read',
      'visitor.create', 'visitor.blacklist', 'checkin.execute', 'checkout.execute', 'branch.manage',
      'branch.emergency.set', 'role.assign', 'report.read', 'audit.read', 'screening.manage'];
    for (const p of perms) await qr.query(`INSERT INTO permissions (id, code) VALUES (UUID(), ?)`, [p]);

    const mapping: Record<string, string[]> = {
      BRANCH_ADMIN: perms.filter((p) => p !== 'role.assign' || true),
      APPROVER: ['visit.read', 'visit.approve', 'visitor.read', 'report.read'],
      SECURITY: ['visit.read', 'visitor.read', 'checkin.execute', 'checkout.execute', 'branch.emergency.set'],
      RECEPTION: ['visit.create', 'visit.read', 'visit.update', 'visitor.read', 'visitor.create', 'checkin.execute', 'checkout.execute'],
      HOST: ['visit.create', 'visit.read', 'visit.update', 'visitor.read'],
    };
    for (const [role, plist] of Object.entries(mapping)) {
      await qr.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT r.id, p.id FROM roles r, permissions p WHERE r.code=? AND p.code IN (?)`,
        [role, plist],
      );
    }
  }

  async down(): Promise<void> { throw new Error('Forward-only migrations'); }
}
