import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import datasource from './data-source';

async function bootstrap() {
  const [email, fullName, employeeCode, address] = process.argv.slice(2);
  const tenant = process.env.BRANDING_PUBLIC_TENANT_ID;
  const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  if (!tenant || !/^[a-zA-Z0-9-]{1,36}$/.test(tenant) || !email || email.length > 255 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName?.trim() || fullName.length > 120 ||
      !employeeCode?.trim() || employeeCode.length > 32 || !address?.trim() || address.length > 255 ||
      password.length < 20 || password.length > 128)
    throw new Error('Supply a tenant, administrator email, full name, employee code, Bangalore address and a 20–128 character password on stdin');
  const hash = await argon2.hash(password, { type: argon2.argon2id });
  await datasource.initialize();
  try {
    await datasource.transaction(async em => {
      await em.query('INSERT INTO tenants (id,name) VALUES (?,?)', [tenant, 'HATSOFF Aviation Services Limited']);
      const branchId = randomUUID();
      await em.query("INSERT INTO branches (id,tenant_id,code,name,city,address) VALUES (?,?,'BLR','Bengaluru','Bengaluru',?)",
        [branchId, tenant, address.trim()]);
      await em.query("INSERT INTO gates (id,branch_id,name) VALUES (?,?,'Main Gate')", [randomUUID(), branchId]);
      const roles = [
        ['SUPER_ADMIN', 'Super Admin'], ['BRANCH_ADMIN', 'Branch Admin'], ['APPROVER', 'Approver'],
        ['SECURITY', 'Security'], ['RECEPTION', 'Reception'], ['HOST', 'Host / Employee'],
      ];
      for (const [code, name] of roles) {
        await em.query('INSERT INTO roles (id,code,name,scope_kind) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE id=id',
          [randomUUID(), code, name, code === 'SUPER_ADMIN' ? 'GLOBAL' : 'BRANCH']);
      }
      const admin = randomUUID();
      await em.query('INSERT INTO users (id,tenant_id,email,password_hash,full_name,employee_code) VALUES (?,?,?,?,?,?)',
        [admin, tenant, email.trim().toLowerCase(), hash, fullName.trim(), employeeCode.trim()]);
      await em.query("INSERT INTO user_roles (id,user_id,role_id) SELECT ?,?,id FROM roles WHERE code='SUPER_ADMIN'",
        [randomUUID(), admin]);
    });
    console.log('Bangalore tenant and first super administrator created.');
  } finally {
    await datasource.destroy();
  }
}
void bootstrap().catch(() => {
  console.error('Bangalore bootstrap failed. Check the account input and whether this tenant already exists.');
  process.exitCode = 1;
});
