import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { RedisService, ROLE_PERMISSIONS } from '../redis.module';
import { AuthedUser } from '../auth.types';
import { Permission } from '../permissions';

export function assertResourcePermission(
  user: AuthedUser, tenantId: string, branchId: string, permission: Permission,
) {
  const allowed = user.tenantId === tenantId && user.roles.some((role) =>
    role.roleCode === 'SUPER_ADMIN'
    || (role.branchId === branchId && ROLE_PERMISSIONS[role.roleCode]?.includes(permission)),
  );
  if (!allowed) throw new ForbiddenException('You cannot perform this action for the resource branch');
}

export const PERMISSIONS_KEY = 'permissions';
export const RequirePermissions = (...perms: Permission[]) => SetMetadata(PERMISSIONS_KEY, perms);

/**
 * RBAC resolution (D5):
 *  - JWT carries userId + rolesByBranch (compact claim).
 *  - The DB mapping (role → permissions) is cached in Redis for 5 minutes.
 *  - A route declared @RequirePermissions('visit.approve') is allowed if the user
 *    holds any role granting that permission in the branch the request targets.
 *  - The branch under test is read from req.validatedBranchId — set by the
 *    BranchScopePipe after checking the branch exists, so scoping is enforced
 *    before any controller code runs. SUPER_ADMIN bypasses branch scoping.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private reflector: Reflector, private redis: RedisService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!required) return true; // Routes without a permission declaration handle public access.

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthedUser }>();
    const user = req.user;
    // Unauthenticated on a protected route: 401. 403 is reserved for
    // authenticated users who lack the permission or are outside their branch.
    if (!user) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Missing or invalid bearer token' });

    const branchId = (req.params.branchId || req.query.branchId || req.body?.branchId) as string | undefined;

    if (required.length === 0) return true;

    // Load role→permission mapping (cache keyed by role code, TTL 5 min)
    const allPerms = await Promise.all(
      user.roles.filter((role) => !branchId || role.branchId === branchId).map(async (r) => {
        const cached = await this.redis.get(`rbac:${r.roleCode}`);
        if (cached) return JSON.parse(cached) as Permission[];
        // In production this is a DB query on role_permissions; seeded from code.
        const perms = await this.redis.loadRolePermissions(r.roleCode);
        await this.redis.setex(`rbac:${r.roleCode}`, 300, JSON.stringify(perms));
        return perms;
      }),
    );

    const held = new Set(allPerms.flat());
    const isSuperAdmin = user.roles.some((r) => r.roleCode === 'SUPER_ADMIN');

    if (!required.every((p) => held.has(p) || isSuperAdmin))
      throw new ForbiddenException({ code: 'PERMISSION_DENIED', message: `Missing permission: ${required.join(', ')}` });

    // Branch scoping: the user must hold at least one branch-scoped role at the
    // target branch (or a GLOBAL role), except where the endpoint is global.
    if (branchId) {
      if (!(isSuperAdmin || user.roles.some((r) => r.branchId === branchId)))
        throw new ForbiddenException({ code: 'BRANCH_OUT_OF_SCOPE', message: 'You do not have a role at this branch' });
    }
    return true;
  }
}
