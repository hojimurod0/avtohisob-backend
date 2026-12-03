import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import {
  forbiddenForStaff,
  isStaffUser,
} from '../helpers/staff-access.helper.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();

    if (!user || !user.role) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Ushbu amalni bajarish uchun ruxsat yoʻq',
      });
    }

    const userRoleStr = String(user.role).toUpperCase();
    const hasRole = requiredRoles
      .map((r) => r.toUpperCase())
      .includes(userRoleStr);

    if (!hasRole) {
      if (isStaffUser(user)) throw forbiddenForStaff();
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Ushbu amalni bajarish uchun ruxsat yoʻq',
      });
    }

    return true;
  }
}
