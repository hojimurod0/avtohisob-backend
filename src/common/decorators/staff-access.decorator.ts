import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import {
  actorOf,
  type Actor,
  type AuthUser,
} from '../helpers/staff-access.helper.js';

export const OWNER_ONLY_KEY = 'ownerOnly';

/**
 * Faqat salon egasi: xodim tokeni bilan 403 `FORBIDDEN_FOR_STAFF`.
 * JwtAuthGuard tekshiradi (controller yoki metod darajasida qo'yiladi).
 */
export const OwnerOnly = () => SetMetadata(OWNER_ONLY_KEY, true);

/** Joriy foydalanuvchi (`request.user`). */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser | undefined =>
    ctx.switchToHttp().getRequest().user,
);

/** Kim kiritgani (`created_by`) uchun: id + ism. */
export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Actor | undefined =>
    actorOf(ctx.switchToHttp().getRequest().user),
);
