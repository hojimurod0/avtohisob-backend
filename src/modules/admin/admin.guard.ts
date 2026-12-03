import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AdminAuthService, adminUnauthorized } from './admin-auth.service.js';
import { adminConfig, normalizeIp } from './admin-config.js';

const ADMIN_LOGIN_ROUTE = 'admin:login-route';
/** Token talab qilinmaydigan admin yo'li (faqat kirish). */
export const AdminLoginRoute = () => SetMetadata(ADMIN_LOGIN_ROUTE, true);

/**
 * Admin yo'llari qo'riqchisi:
 *  - admin sozlanmagan yoki IP ADMIN_ALLOWED_IPS da yo'q — 404 (yo'l umuman yo'qdek);
 *  - token yo'q / yaroqsiz / diler tokeni — 401 ADMIN_UNAUTHORIZED.
 * Diler JWT guard'i bu yo'llarda ishlatilmaydi, admin tokeni esa diler yo'llarida o'tmaydi (boshqa kalit).
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AdminAuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { admin?: unknown }>();
    const cfg = adminConfig();
    const notFound = () =>
      new NotFoundException(
        `Cannot ${req.method} ${(req.originalUrl || req.url).split('?')[0]}`,
      );

    if (!cfg.enabled) throw notFound();
    if (cfg.allowedIps.length && !cfg.allowedIps.includes(normalizeIp(req.ip))) {
      throw notFound();
    }

    const isLogin = this.reflector.getAllAndOverride<boolean>(ADMIN_LOGIN_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isLogin) return true;

    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      throw adminUnauthorized();
    }
    req.admin = await this.auth.verify(header.slice(7).trim());
    return true;
  }
}
