import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { WelcomeMailer } from '../src/modules/users/welcome-mailer';
import { AuthService } from '../src/modules/auth/auth.service';
import { redisClient } from '../src/common/redis.module';

describe('Employee directory (HTTP integration)', () => {
  let app: INestApplication;
  let superToken: string;
  let branchToken: string;
  let hostToken: string;
  const suffix = randomUUID().slice(0, 10);
  const input = {
    fullName: 'Directory test employee', email: `employee-${suffix}@example.com`, employeeCode: `TEST-${suffix}`,
    department: 'QA Operations', branchId: 'branch-blr', role: 'SECURITY', password: 'local-test-password-07',
  };

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => `Bearer ${token}`;
  function login(email: string, password = 'Dev@12345') {
    return http().post('/v1/auth/login').send({ email, password });
  }
  function list(token: string, filters = {}) {
    return http().get('/v1/employees').query(filters).set('Authorization', bearer(token));
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [require('../src/app.module').AppModule] }).overrideProvider(WelcomeMailer).useValue({ send: async () => false, sendWithRetry: async () => false, sendAll: async (list: { id: string }[]) => new Map(list.map(item => [item.id, true])) }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('v1');
    await app.init();
    superToken = (await login('super.admin@hal.example.com').expect(200)).body.accessToken;
    branchToken = (await login('admin.blr@hal.example.com').expect(200)).body.accessToken;
    hostToken = (await login('host.ravi@hal.example.com').expect(200)).body.accessToken;
  });

  it('restricts the directory and changes to the authenticated administrator scope', async () => {
    await http().get('/v1/employees').expect(401);
    await list(hostToken).expect(403);
    await list(branchToken, { branchId: 'branch-nsk' }).expect(403);
    await http().post('/v1/employees').set('Authorization', bearer(branchToken))
      .send({ ...input, branchId: 'branch-nsk' }).expect(403);
    await http().post('/v1/employees').set('Authorization', bearer(branchToken))
      .send({ ...input, role: 'BRANCH_ADMIN' }).expect(403);
    await http().delete('/v1/employees/user-super').set('Authorization', bearer(superToken)).expect(403);
  });

  it('revokes a rotated token family on reuse without revoking a separate sign-in', async () => {
    const auth = app.get(AuthService);
    const newSession = () => auth.issueTokens({
      userId: 'user-host-ravi', tenantId: 'tenant-hal', roles: [{ roleCode: 'HOST', branchId: 'branch-blr' }],
    });
    const original = await newSession();
    const independent = await newSession();
    const rotate = (refreshToken: string) => http().post('/v1/auth/refresh').send({ refreshToken });
    const rotated = (await rotate(original.refreshToken).expect(201)).body;
    await rotate(original.refreshToken).expect(401);
    await rotate(rotated.refreshToken).expect(401);
    await http().get('/v1/auth/me').set('Authorization', bearer(rotated.accessToken)).expect(401);
    await http().get('/v1/auth/me').set('Authorization', bearer(independent.accessToken)).expect(200);

    const parallel = await newSession();
    const attempted = await Promise.all([rotate(parallel.refreshToken), rotate(parallel.refreshToken)]);
    expect(attempted.filter(response => response.status === 201).length).toBeLessThanOrEqual(1);
    expect(attempted.some(response => response.status === 401)).toBe(true);
    const issued = attempted.find(response => response.status === 201);
    if (issued) await rotate(issued.body.refreshToken).expect(401);
  });

  it('accepts any visible characters in an employee ID but rejects empty, control and over-long IDs', async () => {
    const post = (employeeCode: string, key: string) => http().post('/v1/employees').set('Authorization', bearer(branchToken))
      .send({ ...input, email: `${key}-${stamp}@example.com`, employeeCode });
    const stamp = Date.now().toString(36);
    const odd = `a/b<c>}{'"\\ #é ${stamp}`.slice(0, 32);
    const { id } = (await post(odd, 'odd').expect(201)).body;
    const found = await list(branchToken, { search: 'a/b' }).expect(200);
    expect(found.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({ id, employeeCode: odd.toUpperCase() })]));
    await post('', 'empty').expect(400);
    await post('bad\u0000code', 'control').expect(400);
    await post('x'.repeat(33), 'long').expect(400);
    await http().delete('/v1/employees/' + id).set('Authorization', bearer(branchToken)).expect(204);
  });

  it('paginates stable directory results with validated filters', async () => {
    const first = await list(superToken, { page: 1 }).expect(200);
    const second = await list(superToken, { page: 2 }).expect(200);
    expect(first.body.rows).toHaveLength(6);
    expect(second.body.rows.length).toBeGreaterThan(0);
    expect(new Set([...first.body.rows, ...second.body.rows].map((row: any) => row.id)).size)
      .toBe(first.body.rows.length + second.body.rows.length);
    await list(superToken, { page: 0 }).expect(400);
  });

  it('creates an employee, rejects duplicate IDs, applies edits and revokes active sessions on deletion', async () => {
    const { id, welcomeEmailSent } = (await http().post('/v1/employees').set('Authorization', bearer(branchToken)).send(input).expect(201)).body;
    expect(welcomeEmailSent).toBe(false);
    const visible = await list(branchToken, { search: input.employeeCode }).expect(200);
    expect(visible.body.rows).toEqual([expect.objectContaining({ id, email: input.email, role: input.role, active: true })]);
    await http().post('/v1/employees').set('Authorization', bearer(branchToken))
      .send({ ...input, email: 'duplicate-' + input.email }).expect(409);
    const firstSession = (await login(input.email, input.password).expect(200)).body;
    const { password, ...profile } = input;
    await http().patch('/v1/employees/' + id).set('Authorization', bearer(branchToken))
      .send({ ...profile, role: 'APPROVER', department: 'Quality' }).expect(200);
    await http().get('/v1/auth/me').set('Authorization', bearer(firstSession.accessToken)).expect(401);
    await http().post('/v1/auth/refresh').send({ refreshToken: firstSession.refreshToken }).expect(401);
    const changed = await list(branchToken, { search: input.employeeCode, role: 'APPROVER' }).expect(200);
    expect(changed.body.rows).toEqual([expect.objectContaining({ id, department: 'Quality', role: 'APPROVER', active: true })]);
    const secondSession = (await login(input.email, password).expect(200)).body;
    await http().delete('/v1/employees/' + id).set('Authorization', bearer(branchToken)).expect(204);
    await http().get('/v1/auth/me').set('Authorization', bearer(secondSession.accessToken)).expect(401);
    await http().post('/v1/auth/refresh').send({ refreshToken: secondSession.refreshToken }).expect(401);
    const inactive = await list(branchToken, { search: input.email, status: 'inactive' }).expect(200);
    expect(inactive.body.rows).toEqual([expect.objectContaining({ id, active: false, editable: false })]);
  });

  it('lets Super Admin create a branch admin and prevents cross-branch editing or deletion', async () => {
    const other = {
      ...input, branchId: 'branch-nsk', role: 'BRANCH_ADMIN', email: 'admin-' + input.email, employeeCode: 'A-' + input.employeeCode,
    };
    const { id } = (await http().post('/v1/employees').set('Authorization', bearer(superToken)).send(other).expect(201)).body;
    const { password: _password, ...profile } = other;
    await http().patch('/v1/employees/' + id).set('Authorization', bearer(branchToken))
      .send({ ...profile, branchId: 'branch-blr', role: 'HOST' }).expect(403);
    await http().delete('/v1/employees/' + id).set('Authorization', bearer(branchToken)).expect(403);
    const listed = await list(superToken, { branchId: 'branch-nsk', role: 'BRANCH_ADMIN', search: other.email }).expect(200);
    expect(listed.body.rows).toEqual([expect.objectContaining({ id, branchId: 'branch-nsk', role: 'BRANCH_ADMIN' })]);
    await http().delete('/v1/employees/' + id).set('Authorization', bearer(superToken)).expect(204);
  });

  it('imports a branch roster as Hosts and rolls back the entire batch on a duplicate', async () => {
    const row = (key: string) => ({
      fullName: 'Roster employee ' + key, email: `${key}-${suffix}@example.com`, employeeCode: `BULK-${key}-${suffix}`,
      department: 'Import QA', password: 'local-employee-roster-password',
    });
    const importRows = (branchId: string, rows: object[]) => http().post('/v1/employees/bulk')
      .set('Authorization', bearer(branchToken)).send({ branchId, rows });
    const first = row('first');
    const second = row('second');
    await importRows('branch-nsk', [first]).expect(403);
    await importRows('branch-blr', [{ ...first, role: 'SUPER_ADMIN' }]).expect(400);
    const imported = await importRows('branch-blr', [first, second]).expect(201);
    expect(imported.body).toMatchObject({ created: 2, welcomeEmailsSent: 2, employees: [
      { email: first.email, welcomeEmail: 'sent' }, { email: second.email, welcomeEmail: 'sent' },
    ] });
    const latest = await list(branchToken, { role: 'HOST', search: suffix }).expect(200);
    expect(latest.body.rows.slice(0, 2)).toEqual([
      expect.objectContaining({ email: second.email, role: 'HOST' }),
      expect.objectContaining({ email: first.email, role: 'HOST' }),
    ]);
    const rollback = row('rollback');
    await importRows('branch-blr', [rollback, first]).expect(409);
    const skipped = await list(branchToken, { search: rollback.email }).expect(200);
    expect(skipped.body.rows).toEqual([]);
  });

  afterAll(async () => {
    await app?.close();
    redisClient.disconnect();
  });
});
