/**
 * HAL VMS dev seed — one-time, transactional installation of fixed fixtures.
 * Refuses to run in production.
 *
 * Usage (local):
 *   docker compose up -d && docker compose run --rm seed
 * or from the host with a reachable DB:
 *   DB_HOST=127.0.0.1 DB_PORT=33061 npm run seed   (backend/)
 */
import mysql from 'mysql2/promise';
import argon2 from 'argon2';
import { setTimeout as wait } from 'node:timers/promises';

if (process.env.NODE_ENV === 'production') {
  console.error('REFUSING TO SEED: NODE_ENV=production');
  process.exit(1);
}

const PWD = 'Dev@12345';
const host = process.env.DB_HOST || 'localhost';
const connection = {
  host,
  allowPublicKeyRetrieval: ['127.0.0.1', 'localhost', '::1'].includes(host),
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'vms',
  password: process.env.DB_PASSWORD || 'vms',
  database: process.env.DB_NAME || 'hal_vms',
};
const retryable = new Set(['EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT']);

async function connect() {
  for (let attempt = 1; ; attempt++) {
    try { return await mysql.createConnection(connection); }
    catch (error) {
      if (attempt === 10 || !retryable.has(error.code)) throw error;
      console.warn(`Waiting for MySQL at ${connection.host} (${error.code})`);
      await wait(2000);
    }
  }
}
const c = await connect();
await c.query('CREATE TABLE IF NOT EXISTS local_seed_runs (version VARCHAR(40) PRIMARY KEY) ENGINE=InnoDB');
await c.beginTransaction();
const [claim] = await c.execute("INSERT IGNORE INTO local_seed_runs VALUES ('initial-fixtures')");
if (!claim.affectedRows) {
  await c.rollback();
  await c.end();
  console.log('Local fixtures already initialized.');
  process.exit(0);
}

const T = 'tenant-hal';
const BR = { blr: 'branch-blr', nsk: 'branch-nsk', hyd: 'branch-hyd' };

const insertFixture = (sql, params) => c.execute(sql, params);
const now = () => new Date();
const h = (n) => new Date(Date.now() + n * 3600e3);

// ---------- tenant ----------
await insertFixture(
  `INSERT INTO tenants (id, name, is_active) VALUES (?,?,TRUE)
   ON DUPLICATE KEY UPDATE id=id`,
  [T, 'Hindustan Aeronautics Limited'],
);

// ---------- roles + permissions + mapping ----------
const roles = [
  ['role-super-admin', 'SUPER_ADMIN', 'Super Admin', 'GLOBAL'],
  ['role-branch-admin', 'BRANCH_ADMIN', 'Branch Admin', 'BRANCH'],
  ['role-approver', 'APPROVER', 'Approver', 'BRANCH'],
  ['role-security', 'SECURITY', 'Security', 'BRANCH'],
  ['role-reception', 'RECEPTION', 'Reception', 'BRANCH'],
  ['role-host', 'HOST', 'Host / Employee', 'BRANCH'],
];
for (const [id, code, name, scope] of roles)
  await insertFixture(`INSERT INTO roles (id, code, name, scope_kind) VALUES (?,?,?,?)
    ON DUPLICATE KEY UPDATE id=id`, [id, code, name, scope]);

const perms = ['visit.create','visit.read','visit.update','visit.approve','visitor.read','visitor.directory','visitor.create',
  'visitor.blacklist','checkin.execute','checkout.execute','branch.manage','branch.emergency.set',
  'role.assign','report.read','audit.read','screening.manage','report.send','visit.pre_register','visit.walk_in','presence.read','employee.manage'];
for (const code of perms)
  await insertFixture(`INSERT INTO permissions (id, code) VALUES (?,?) ON DUPLICATE KEY UPDATE id=id`,
    [`perm-${code.replace(/\./g, '-')}`, code]);

const map = {
  BRANCH_ADMIN: perms.filter(p => !['visit.pre_register','visit.walk_in'].includes(p)),
  APPROVER: ['visit.read', 'visit.approve', 'visitor.read'],
  SECURITY: ['visit.read', 'visitor.read', 'visitor.directory', 'checkin.execute', 'checkout.execute', 'branch.emergency.set', 'presence.read'],
  RECEPTION: ['visit.create', 'visit.read', 'visit.update', 'visitor.read', 'visitor.directory', 'visitor.create', 'visit.walk_in'],
  HOST: ['visit.create', 'visit.read', 'visit.update', 'visit.approve', 'visitor.read', 'visit.pre_register'],
};
for (const [role, plist] of Object.entries(map)) {
  for (const p of plist) {
    await insertFixture(
      `INSERT IGNORE INTO role_permissions (role_id, permission_id)
       SELECT r.id, p.id FROM roles r, permissions p WHERE r.code=? AND p.code=?`,
      [role, p],
    );
  }
}

// ---------- branches / gates / departments ----------
const branches = [
  [BR.blr, 'BLR', 'Bengaluru', 'Bengaluru', 'HAL Bengaluru Complex, Bengaluru, Karnataka'],
  [BR.nsk, 'NSK', 'Nashik', 'Nashik', 'HAL Nashik Division, Nashik, Maharashtra'],
  [BR.hyd, 'HYD', 'Hyderabad', 'Hyderabad', 'HAL Hyderabad Division, Hyderabad, Telangana'],
];
for (const [id, code, name, city, addr] of branches)
  await insertFixture(`INSERT INTO branches (id, tenant_id, code, name, city, address)
    VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`,
    [id, T, code, name, city, addr]);

for (const b of Object.values(BR)) for (const g of ['Main Gate', 'Vehicle Gate'])
await insertFixture(`INSERT INTO gates (id, branch_id, name, kind, is_active) VALUES (?,?,?,?,TRUE)    ON DUPLICATE KEY UPDATE id=id`,
    [`gate-${b.slice(-3)}-${g.split(' ')[0].toLowerCase()}`, b, g, g === 'Vehicle Gate' ? 'VEHICLE' : 'PEDESTRIAN']);

const depts = [
  ['dept-blr-eng', 'Engineering'],
  ['dept-blr-prod', 'Production'],
  ['dept-blr-sec', 'Security & Administration'],
];
for (const [id, name] of depts)
  await insertFixture(`INSERT INTO departments (id, branch_id, name) VALUES (?,?,?)
    ON DUPLICATE KEY UPDATE id=id`, [id, BR.blr, name]);

// ---------- users ----------
const hash = await argon2.hash(PWD);
const users = [
  ['user-super', 'super.admin@hal.example.com', 'V. Sharma (Super Admin)', '+919900000001', 'EMP-0001'],
  ['user-admin-blr', 'admin.blr@hal.example.com', 'K. Rao (Branch Admin, BLR)', '+919900000002', 'EMP-0002'],
  ['user-sec-blr', 'security.blr@hal.example.com', 'Gate Guard Singh (Security, BLR)', '+919900000003', 'EMP-0003'],
  ['user-rec-blr', 'reception.blr@hal.example.com', 'A. Fernandes (Reception, BLR)', '+919900000004', 'EMP-0004'],
  ['user-host-ravi', 'host.ravi@hal.example.com', 'Ravi Menon (Host, BLR)', '+919900000005', 'EMP-0005'],
  ['user-host-meera', 'host.meera@hal.example.com', 'Meera Iyer (Host, BLR)', '+919900000006', 'EMP-0006'],
  ['user-host-arjun', 'host.arjun@hal.example.com', 'Arjun Nair (Host, BLR)', '+919900000007', 'EMP-0007'],
  ['user-approver-blr', 'approver.blr@hal.example.com', 'S. Kulkarni (Approver, BLR)', '+919900000008', 'EMP-0008'],
];
for (const [id, email, name, phone, emp] of users)
  await insertFixture(`INSERT INTO users (id, tenant_id, email, password_hash, full_name, phone, employee_code, is_active, mfa_enabled)
      VALUES (?,?,?,?,?,?,?,TRUE,FALSE)
    ON DUPLICATE KEY UPDATE id=id`,
    [id, T, email, hash, name, phone, emp]);

const grants = [
  ['ur-super', 'user-super', 'role-super-admin', null],
  ['ur-admin', 'user-admin-blr', 'role-branch-admin', BR.blr],
  ['ur-sec', 'user-sec-blr', 'role-security', BR.blr],
  ['ur-rec', 'user-rec-blr', 'role-reception', BR.blr],
  ['ur-host-ravi', 'user-host-ravi', 'role-host', BR.blr],
  ['ur-host-meera', 'user-host-meera', 'role-host', BR.blr],
  ['ur-host-arjun', 'user-host-arjun', 'role-host', BR.blr],
  ['ur-approver', 'user-approver-blr', 'role-approver', BR.blr],
];
for (const [id, u, r, b] of grants) {
  const [existing] = await c.execute('SELECT id FROM user_roles WHERE user_id=? LIMIT 1', [u]);
  if (existing.length) continue;
  await insertFixture(`INSERT INTO user_roles (id, user_id, role_id, branch_id) VALUES (?,?,?,?)
    ON DUPLICATE KEY UPDATE id=id`, [id, u, r, b]);
}

// ---------- watchlist + auto-approve ----------
await insertFixture(`INSERT INTO watchlist (id, tenant_id, full_name, phone, severity, reason, added_by, expires_at)
  VALUES (?,?,?,?,?,?,?,NULL) ON DUPLICATE KEY UPDATE id=id`,
  ['watch-1', T, 'Rakesh Verma', '+919911111111', 'BLOCK', 'Escorted off premises 2025-11; banned by security committee.', 'user-admin-blr']);
await insertFixture(`INSERT INTO watchlist (id, tenant_id, full_name, company, severity, reason, added_by, expires_at)
  VALUES (?,?,?,?,?,?,?,NULL) ON DUPLICATE KEY UPDATE id=id`,
  ['watch-2', T, 'Dinesh Traders Agent', 'Dinesh Traders', 'WATCH', 'Repeated no-show appointments; verify purpose at gate.', 'user-admin-blr']);

await insertFixture(`INSERT INTO auto_approve_rules (id, branch_id, priority, match_company, match_purpose, min_past_visits, action, is_active)
  VALUES (?,?,10,?,?,3,'AUTO_APPROVE',TRUE)
  ON DUPLICATE KEY UPDATE id=id`,
  ['rule-1', BR.blr, 'Tata Consultancy Services', 'VENDOR_DELIVERY']);

// ---------- visitors ----------
const visitors = [
  ['vis-a', '7f1c' + 'a'.repeat(60), 'Anita Desai', '+919987650001', 'anita.desai@customer.example.com', 'Tata Consultancy Services'],
  ['vis-b', '7f1c' + 'b'.repeat(60), 'Bhaskar Reddy', '+919987650002', null, 'Bharat Forge'],
  ['vis-c', '7f1c' + 'c'.repeat(60), 'Chetan Joshi', '+919987650003', null, 'Tata Consultancy Services'],
  ['vis-d', '7f1c' + 'd'.repeat(60), 'Divya Krishnan', '+919987650004', null, 'Siemens'],
  ['vis-e', '7f1c' + 'e'.repeat(60), 'Eshan Gupta', '+919987650005', null, 'L&T'],
];
for (const [id, ih, name, phone, email, company] of visitors)
  await insertFixture(`INSERT INTO visitors (id, tenant_id, identity_hash, full_name, phone, email, company, consent_at)
    VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`, [id, T, ih, name, phone, email ?? `${id}@example.test`, company, now()]);

// ---------- visits in 5 states ----------
const V = (id, vis, host, status, src, startH, endH, policy) =>
  insertFixture(`INSERT INTO visits (id, tenant_id, branch_id, visitor_id, host_user_id, department_id, purpose, status,
    source, scheduled_start, scheduled_end, checked_in_at, checked_out_at, checked_in_gate, badge_no,
    approval_policy, nda_signed_at, health_declared_at, notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE id=id`,
    [id, T, BR.blr, vis, host, 'dept-blr-eng', 'MEETING', status, src, h(startH), h(endH),
      status === 'CHECKED_IN' || status === 'CHECKED_OUT' ? h(-1) : null,
      status === 'CHECKED_OUT' ? h(0) : null,
      status === 'CHECKED_IN' || status === 'CHECKED_OUT' ? 'gate-blr-main' : null,
      status === 'CHECKED_IN' || status === 'CHECKED_OUT' ? `BLR-${id.slice(-3).toUpperCase()}` : null,
      policy, null, status === 'CHECKED_IN' || status === 'CHECKED_OUT' ? h(-1) : null,
      'Seeded sample visit']);

await V('visit-invited', 'vis-a', 'user-host-ravi', 'INVITED', 'PRE_REG', 2, 3, 'HOST_ONLY');
await V('visit-pending', 'vis-b', 'user-host-meera', 'PENDING_APPROVAL', 'PRE_REG', 4, 5, 'HOST_THEN_APPROVER');
await V('visit-approved', 'vis-c', 'user-host-ravi', 'APPROVED', 'PRE_REG', 6, 7, 'APPROVER_ONLY');
await V('visit-in', 'vis-d', 'user-host-arjun', 'CHECKED_IN', 'WALK_IN', -1, 2, 'HOST_ONLY');
await V('visit-out', 'vis-e', 'user-host-ravi', 'CHECKED_OUT', 'WALK_IN', -4, -1, 'HOST_ONLY');

// approval steps for pending + approved
await insertFixture(`INSERT INTO approval_steps (id, visit_id, seq, approver_user_id, status, decided_at, comment, escalate_after_minutes)
  VALUES (?,?,1,?,'APPROVED',?,'Host approved',30)
  ON DUPLICATE KEY UPDATE id=id`, ['step-p1', 'visit-pending', 'user-host-meera', h(-2)]);
await insertFixture(`INSERT INTO approval_steps (id, visit_id, seq, approver_role, status, escalate_after_minutes)
  VALUES (?,?,2,'APPROVER','PENDING',60) ON DUPLICATE KEY UPDATE id=id`, ['step-p2', 'visit-pending']);
await insertFixture(`INSERT INTO approval_steps (id, visit_id, seq, approver_user_id, status, decided_at, comment, escalate_after_minutes)
  VALUES (?,?,1,?,'APPROVED',?,'Cleared for visit',60)
  ON DUPLICATE KEY UPDATE id=id`, ['step-a1', 'visit-approved', 'user-approver-blr', h(-1)]);

// presence for the checked-in visit
const [[sampleInside]] = await c.query("SELECT status FROM visits WHERE id='visit-in'");
if (sampleInside?.status === 'CHECKED_IN') await insertFixture(`INSERT INTO presence (visit_id, branch_id, visitor_id, visitor_name, host_name, badge_no, since)
  VALUES (?,?,?,?,?,?,?)
  ON DUPLICATE KEY UPDATE visit_id=visit_id`,
  ['visit-in', BR.blr, 'vis-d', 'Divya Krishnan', 'Arjun Nair', 'BLR-IN', h(-1)]);

await c.commit();
await c.end();

console.log(`
============================================================
 HAL VMS SEEDED (tenant: Hindustan Aeronautics Limited)
 Branches: BLR / NSK / HYD (2 gates each; 3 depts at BLR)

 Logins (password for all: ${PWD})
   Super Admin    super.admin@hal.example.com
   Branch Admin   admin.blr@hal.example.com      (BLR)
   Security       security.blr@hal.example.com   (BLR)
   Reception      reception.blr@hal.example.com  (BLR)
   Host           host.ravi@hal.example.com      (BLR)
   Approver       approver.blr@hal.example.com   (BLR)
   Extra hosts    host.meera@ / host.arjun@hal.example.com

 Sample visits (BLR): INVITED visit-invited, PENDING visit-pending,
   APPROVED visit-approved, CHECKED_IN visit-in, CHECKED_OUT visit-out
 Watchlist: BLOCK Rakesh Verma, WATCH Dinesh Traders Agent
 Auto-approve rule: TCS + VENDOR_DELIVERY + >=3 past visits
============================================================
`);
