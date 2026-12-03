import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { OWNER_ONLY_KEY } from '../decorators/staff-access.decorator.js';
import {
  forbiddenForStaff,
  isStaffUser,
} from '../helpers/staff-access.helper.js';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const ok = await (super.canActivate(context) as Promise<boolean>);
    if (!ok) return false;

    // Xodim (staff) tokeni bilan faqat egasiga ruxsat etilgan yo'l — 403 FORBIDDEN_FOR_STAFF.
    const ownerOnly = this.reflector.getAllAndOverride<boolean>(
      OWNER_ONLY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (ownerOnly && isStaffUser(context.switchToHttp().getRequest().user)) {
      throw forbiddenForStaff();
    }
    return true;
  }
}
