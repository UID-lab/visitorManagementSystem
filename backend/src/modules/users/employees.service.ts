import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { DataSource, EntityManager } from 'typeorm';
import { WelcomeMailer, type WelcomeStatus } from './welcome-mailer';
import type { AuthedUser } from '../../common/auth.types';
import { assertResourcePermission } from '../../common/guards/permissions.guard';
import { CreateEmployeeInput, EmployeeImportInput, EmployeeInput, employeeRoles, staffRoles } from './employee.dto';

/** Stored form of an employee ID: upper-cased, and still within the 32 character column afterwards. */
const employeeCodeKey = (code: string) => {
  const key = code.toUpperCase();
  if ([...key].length > 32) throw new BadRequestException('Employee ID is too long');
  return key;
};

type Filters = { branchId?: string; role?: string; status?: string; search?: string; page?: string };
type Assignment = { role: string; branchId: string | null };
const isSuperAdmin = (user: AuthedUser) => user.roles.some(role => role.roleCode === 'SUPER_ADMIN');
const isEmployeeRole = (role: string) => staffRoles.some(code => code === role);
const pageSize = 6;
const displayBranch = 'COALESCE(ur.branch_id, d.branch_id)';
const directory = `FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id
  LEFT JOIN departments d ON d.id=u.department_id LEFT JOIN branches b ON b.id=${displayBranch} AND b.tenant_id=u.tenant_id`;

@Injectable()
export class EmployeesService {
  constructor(private readonly db: DataSource, private readonly welcome: WelcomeMailer) {}

  async list(user: AuthedUser, filters: Filters) {
    const page = Number(filters.page ?? 1);
    const search = filters.search?.trim();
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || (search && search.length > 120) ||
      (filters.role && !employeeRoles.some(role => role === filters.role)) ||
      (filters.status && !['active', 'inactive', 'all'].includes(filters.status))) {
      throw new BadRequestException('Choose valid employee filters');
    }
    const superAdmin = isSuperAdmin(user);
    const branches = user.roles.flatMap(role => role.roleCode === 'BRANCH_ADMIN' && role.branchId ? [role.branchId] : []);
    if (filters.branchId) assertResourcePermission(user, user.tenantId, filters.branchId, 'employee.manage');
    const clauses = ['u.tenant_id=?'];
    const params: (string | string[] | number)[] = [user.tenantId];
    if (!superAdmin) {
      if (!branches.length) throw new ForbiddenException();
      clauses.push("ur.branch_id IN (?) AND r.code<>'SUPER_ADMIN'"); params.push(branches);
    }
    if (filters.branchId) { clauses.push(`${displayBranch}=?`); params.push(filters.branchId); }
    if (filters.role) { clauses.push('r.code=?'); params.push(filters.role); }
    if (filters.status !== 'all') { clauses.push('u.is_active=?'); params.push(filters.status === 'inactive' ? 0 : 1); }
    if (search) {
      clauses.push(' (LOCATE(?,u.full_name)>0 OR LOCATE(?,u.email)>0 OR LOCATE(?,u.employee_code)>0)');
      params.push(search, search, search);
    }
    const where = clauses.join(' AND ');
    const [count] = await this.db.query(`SELECT COUNT(*) AS total ${directory} WHERE ${where}`, params);
    const rows = await this.db.query(
      `SELECT u.id, u.full_name AS fullName, u.email, u.employee_code AS employeeCode, u.is_active AS active,
       ${displayBranch} AS branchId, b.name AS branchName, r.code AS role, d.name AS department,
       (SELECT COUNT(*) FROM user_roles all_roles WHERE all_roles.user_id=u.id) AS roleCount
       ${directory} WHERE ${where} ORDER BY u.created_at DESC, u.id DESC, ur.id LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    return { page, pageSize, total: Number(count.total), rows: rows.map(({ roleCount, active, ...row }: {
      roleCount: number | string; active: number; id: string; role: string;
    }) => ({ ...row, active: Boolean(Number(active)), editable: Boolean(Number(active)) && row.id !== user.userId &&
      Number(roleCount) === 1 && (superAdmin || isEmployeeRole(row.role)) })) };
  }

  async create(user: AuthedUser, input: CreateEmployeeInput) {
    this.assertAssignment(user, input);
    const passwordHash = await argon2.hash(input.password);
    const id = await this.write(user, em => this.insert(em, user, input, passwordHash));
    // The account exists regardless of the outcome; report exactly what happened to the email.
    const welcomeEmailSent = await this.welcome.sendWithRetry(id, input.fullName, input.email.toLowerCase());
    return { id, welcomeEmailSent, welcomeEmail: (welcomeEmailSent ? 'sent' : 'failed') as WelcomeStatus };
  }

  async bulk(user: AuthedUser, input: EmployeeImportInput) {
    assertResourcePermission(user, user.tenantId, input.branchId, 'employee.manage');
    const emails = new Set(input.rows.map(row => row.email.toLowerCase()));
    const employeeCodes = new Set(input.rows.map(row => employeeCodeKey(row.employeeCode)));
    if (emails.size !== input.rows.length || employeeCodes.size !== input.rows.length) {
      throw new ConflictException('The import contains a repeated email or employee ID');
    }
    const accounts: { profile: EmployeeInput; passwordHash: string }[] = [];
    for (const { password, ...profile } of input.rows) {
      accounts.push({
        profile: { ...profile, branchId: input.branchId, role: 'HOST' },
        passwordHash: await argon2.hash(password),
      });
    }
    const created = await this.write(user, async em => {
      const rows: { id: string; name: string; email: string }[] = [];
      for (const { profile, passwordHash } of accounts) {
        rows.push({ id: await this.insert(em, user, profile, passwordHash), name: profile.fullName, email: profile.email.toLowerCase() });
      }
      return rows;
    });
    // Every imported employee gets a welcome email once the import has committed. A mail problem never undoes or
    // fails the import; each employee reports whether the mail server really accepted their message.
    const delivery = await this.welcome.sendAll(created);
    const employees = created.map(({ id, email }) => ({ id, email, welcomeEmail: (delivery.get(id) ? 'sent' : 'failed') as WelcomeStatus }));
    return { created: created.length, welcomeEmailsSent: employees.filter(item => item.welcomeEmail === 'sent').length, employees };
  }

  private async insert(em: EntityManager, user: AuthedUser, input: EmployeeInput, passwordHash: string) {
    const assignment = await this.resolveAssignment(em, user, input);
    const id = randomUUID();
    await em.query(
      'INSERT INTO users (id,tenant_id,email,password_hash,full_name,employee_code,department_id) VALUES (?,?,?,?,?,?,?)',
      [id, user.tenantId, input.email.toLowerCase(), passwordHash, input.fullName, employeeCodeKey(input.employeeCode), assignment.departmentId],
    );
    await this.grant(em, user, id, assignment.roleId, assignment.roleBranch);
    return id;
  }

  async update(user: AuthedUser, id: string, input: EmployeeInput) {
    this.assertAssignment(user, input);
    return this.write(user, async em => {
      const target = await this.assertTarget(em, user, id);
      if (!isSuperAdmin(user) && target.branchId !== input.branchId) throw new ForbiddenException('Branch admins cannot transfer employees');
      const assignment = await this.resolveAssignment(em, user, input);
      await em.query(
        'UPDATE users SET email=?, full_name=?, employee_code=?, department_id=?, auth_version=auth_version+1 WHERE id=?',
        [input.email.toLowerCase(), input.fullName, employeeCodeKey(input.employeeCode), assignment.departmentId, id],
      );
      await em.query('DELETE FROM user_roles WHERE user_id=?', [id]);
      await this.grant(em, user, id, assignment.roleId, assignment.roleBranch);
      return { id };
    });
  }

  async remove(user: AuthedUser, id: string) {
    await this.write(user, async em => {
      await this.assertTarget(em, user, id);
      await em.query('UPDATE users SET is_active=FALSE, auth_version=auth_version+1 WHERE id=?', [id]);
    });
  }

  private assertAssignment(user: AuthedUser, input: EmployeeInput) {
    assertResourcePermission(user, user.tenantId, input.branchId, 'employee.manage');
    if (!isSuperAdmin(user) && !isEmployeeRole(input.role)) throw new ForbiddenException('Only Super Admins assign administrator roles');
  }

  private async assertTarget(em: EntityManager, user: AuthedUser, id: string): Promise<Assignment> {
    const [target] = await em.query('SELECT is_active FROM users WHERE id=? AND tenant_id=?', [id, user.tenantId]);
    if (!target || !Number(target.is_active)) throw new NotFoundException('Active employee not found');
    const roles: Assignment[] = await em.query(
      'SELECT r.code AS role, ur.branch_id AS branchId FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?', [id],
    );
    if (id === user.userId) throw new ForbiddenException('Ask another administrator to manage your account');
    if (!isSuperAdmin(user) && (roles.length !== 1 || !roles[0].branchId || !isEmployeeRole(roles[0].role))) throw new ForbiddenException();
    if (!isSuperAdmin(user)) assertResourcePermission(user, user.tenantId, roles[0].branchId!, 'employee.manage');
    if (roles.length !== 1) throw new ConflictException('Accounts with multiple or missing assignments require separate role administration');
    return roles[0];
  }

  private async resolveAssignment(em: EntityManager, user: AuthedUser, input: EmployeeInput) {
    const [branch] = await em.query('SELECT id FROM branches WHERE id=? AND tenant_id=?', [input.branchId, user.tenantId]);
    if (!branch) throw new NotFoundException('Branch not found');
    const [role] = await em.query('SELECT id FROM roles WHERE code=?', [input.role]);
    if (!role) throw new BadRequestException('Role not available');
    await em.query('INSERT INTO departments (id,branch_id,name) VALUES (?,?,?) ON DUPLICATE KEY UPDATE name=name',
      [randomUUID(), input.branchId, input.department]);
    const [department] = await em.query('SELECT id FROM departments WHERE branch_id=? AND name=?', [input.branchId, input.department]);
    return { departmentId: department.id, roleId: role.id, roleBranch: input.role === 'SUPER_ADMIN' ? null : input.branchId };
  }

  private async grant(em: EntityManager, user: AuthedUser, id: string, roleId: string, branchId: string | null) {
    await em.query('INSERT INTO user_roles (id,user_id,role_id,branch_id,granted_by) VALUES (?,?,?,?,?)',
      [randomUUID(), id, roleId, branchId, user.userId]);
  }

  private async write<T>(user: AuthedUser, operation: (em: EntityManager) => Promise<T>) {
    try {
      return await this.db.transaction(async em => {
        await em.query('SELECT id FROM tenants WHERE id=? FOR UPDATE', [user.tenantId]);
        const [actor] = await em.query('SELECT is_active FROM users WHERE id=? AND tenant_id=?', [user.userId, user.tenantId]);
        const roles = await em.query(
          'SELECT r.code AS roleCode, ur.branch_id AS branchId FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?', [user.userId],
        );
        const scopes = (assignments: AuthedUser['roles']) => assignments.map(role => `${role.roleCode}:${role.branchId ?? ''}`).sort().join('|');
        if (!Number(actor?.is_active) || scopes(roles) !== scopes(user.roles)) {
          throw new ForbiddenException('Your administrative access has changed. Sign in again.');
        }
        return operation(em);
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new ConflictException('Email or employee ID is already in use');
      throw error;
    }
  }
}
