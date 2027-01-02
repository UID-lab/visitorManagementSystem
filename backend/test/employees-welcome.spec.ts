import { EmployeesService } from '../src/modules/users/employees.service';

jest.mock('argon2', () => ({ hash: jest.fn().mockResolvedValue('hashed') }));

const admin = { userId: 'admin', tenantId: 't1', roles: [{ roleCode: 'SUPER_ADMIN', branchId: null }] } as any;
const row = (n: number) => ({ fullName: `Host ${n}`, email: `Host${n}@Example.test`, employeeCode: `E${n}`, department: 'Ops', password: 'Initial-Password-1' });

function setup(welcome: object) {
  const em = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('SELECT is_active FROM users')) return [{ is_active: 1 }];
      if (sql.includes('FROM user_roles ur JOIN roles')) return [{ roleCode: 'SUPER_ADMIN', branchId: null }];
      if (sql.includes('FROM branches')) return [{ id: 'b1' }];
      if (sql.includes('FROM roles')) return [{ id: 'r1' }];
      if (sql.includes('FROM departments')) return [{ id: 'd1' }];
      return [];
    }),
  };
  const db = { transaction: async (fn: any) => fn(em) };
  return { em, service: new EmployeesService(db as any, welcome as any) };
}
const inserts = (em: { query: jest.Mock }) => em.query.mock.calls.filter(([sql]) => String(sql).startsWith('INSERT INTO users'));

describe('bulk employee creation welcome email', () => {
  const delivered = (sent: Record<string, boolean>) => jest.fn(async (list: { id: string; email: string }[]) =>
    new Map(list.map(item => [item.id, sent[item.email] ?? true])));

  it('creates every account and sends one welcome email per employee', async () => {
    const welcome = { send: jest.fn(), sendAll: delivered({}) };
    const { em, service } = setup(welcome);
    const result = await service.bulk(admin, { branchId: 'b1', rows: [row(1), row(2)] } as any);
    expect(inserts(em)).toHaveLength(2);
    expect(em.query).toHaveBeenCalledWith('SELECT id FROM roles WHERE code=?', ['HOST']);
    expect(em.query).toHaveBeenCalledWith('INSERT INTO user_roles (id,user_id,role_id,branch_id,granted_by) VALUES (?,?,?,?,?)',
      expect.arrayContaining([expect.any(String), expect.any(String), 'r1', 'b1', 'admin']));
    expect(welcome.sendAll).toHaveBeenCalledTimes(1);
    expect(welcome.sendAll.mock.calls[0][0]).toEqual([
      expect.objectContaining({ name: 'Host 1', email: 'host1@example.test' }),
      expect.objectContaining({ name: 'Host 2', email: 'host2@example.test' }),
    ]);
    expect(result).toMatchObject({ created: 2, welcomeEmailsSent: 2, employees: [
      { email: 'host1@example.test', welcomeEmail: 'sent' }, { email: 'host2@example.test', welcomeEmail: 'sent' },
    ] });
  });

  it('still succeeds and reports exactly which emails the mail server did not accept', async () => {
    const welcome = { sendAll: delivered({ 'host2@example.test': false }) };
    const { service } = setup(welcome);
    await expect(service.bulk(admin, { branchId: 'b1', rows: [row(1), row(2)] } as any)).resolves.toMatchObject({
      created: 2, welcomeEmailsSent: 1,
      employees: [{ welcomeEmail: 'sent' }, { email: 'host2@example.test', welcomeEmail: 'failed' }],
    });
  });

  it('sends no welcome email when the import is rejected', async () => {
    const welcome = { sendAll: jest.fn() };
    const { service } = setup(welcome);
    await expect(service.bulk(admin, { branchId: 'b1', rows: [row(1), row(1)] } as any)).rejects.toThrow('repeated email');
    expect(welcome.sendAll).not.toHaveBeenCalled();
  });
});

describe('single employee creation welcome email status', () => {
  const input = { ...row(1), branchId: 'b1', role: 'HOST' } as any;

  it('reports "sent" only when the mail server accepted the message', async () => {
    const welcome = { sendWithRetry: jest.fn().mockResolvedValue(true) };
    const { service } = setup(welcome);
    await expect(service.create(admin, input)).resolves.toMatchObject({ welcomeEmailSent: true, welcomeEmail: 'sent' });
    expect(welcome.sendWithRetry).toHaveBeenCalledWith(expect.any(String), 'Host 1', 'host1@example.test');
  });

  it('keeps the account and reports "failed" when the email could not be sent', async () => {
    const welcome = { sendWithRetry: jest.fn().mockResolvedValue(false) };
    const { em, service } = setup(welcome);
    await expect(service.create(admin, input)).resolves.toMatchObject({ welcomeEmailSent: false, welcomeEmail: 'failed' });
    expect(inserts(em)).toHaveLength(1);
  });
});
