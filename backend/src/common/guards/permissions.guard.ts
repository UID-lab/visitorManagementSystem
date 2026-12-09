import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ROLE_PERMISSIONS } from '../redis.module';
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

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!required) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthedUser }>();
    const user = req.user;
    if (!user) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Missing or invalid bearer token' });

    const branchId = req.params.branchId || req.query.branchId || req.body?.branchId;
    const held = new Set(user.roles
      .filter(role => !branchId || role.branchId === branchId)
      .flatMap(role => ROLE_PERMISSIONS[role.roleCode] ?? []));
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
