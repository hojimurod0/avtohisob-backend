import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Dealership, Staff } from '@prisma/client';
import bcrypt from 'bcrypt';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { TokenService } from '../../common/services/token.service.js';
import {
  changePasswordAttemptsMap,
  invalidCredentials,
  justLocked,
  LOCK_DURATION_MS,
  type LoginLockNotifier,
  MAX_FAILED_ATTEMPTS,
  MAX_FAILED_ATTEMPTS_PER_PHONE,
  phoneJustLocked,
  phoneLockedFor,
  remainingLockMinutes,
  reservePhoneAttempt,
  tooManyAttempts,
  TRUSTED_RESERVATION,
} from './auth-lockout.js';
import {
  assertDealershipAccess,
  dealershipAccessError,
  subscriptionInfo,
} from './dealership-access.js';
import {
  hashToken,
  passwordVersion,
  REFRESH_TOKEN_TTL_MS,
} from './auth-tokens.js';

/** Xodim (F1) kirishi: egasi bilan bir xil telefon + PIN, token ichida role `staff`. */
export interface StaffAuthContext {
  prisma: PrismaService;
  tokenService: TokenService;
  /** Raqam bloklanganda salon egasiga xabar (S-1). */
  onLocked?: LoginLockNotifier;
}

export type StaffWithDealership = Staff & { dealership: Dealership };

export const STAFF_ROLE = 'staff';

export function staffBlockedError() {
  return new ForbiddenException({
    code: 'STAFF_BLOCKED',
    message: 'Akkauntingiz bloklangan. Salon egasiga murojaat qiling',
  });
}

/** Xodim uchun access/refresh juftligi; refresh token xeshi `staff_id` bilan saqlanadi. */
export async function issueStaffSession(
  ctx: StaffAuthContext,
  staff: Pick<Staff, 'id' | 'phone' | 'dealershipId' | 'passwordChangedAt'>,
  expiresAt?: Date,
) {
  const tokens = await ctx.tokenService.generateTokens({
    sub: staff.id,
    phone: staff.phone,
    role: STAFF_ROLE,
    dealership_id: staff.dealershipId,
    pv: passwordVersion(staff.passwordChangedAt),
  });
  await ctx.prisma.refreshToken.create({
    data: {
      dealershipId: staff.dealershipId,
      staffId: staff.id,
      tokenHash: hashToken(tokens.refresh_token),
      expiresAt: expiresAt ?? new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    },
  });
  return tokens;
}

/** Login/`me` javobidagi xodim profili (egasi javobi bilan bir xil shakl + `position`). */
export function staffProfile(staff: StaffWithDealership, now = new Date()) {
  return {
    id: staff.id,
    name: staff.name,
    phone: staff.phone,
    role: STAFF_ROLE,
    position: staff.position,
    dealership_id: staff.dealershipId,
    dealership_name: staff.dealership.name,
    subscription: subscriptionInfo(staff.dealership.paidUntil, now),
  };
}

/**
 * Xodim kirishi. Xotiradagi (telefon+IP, IP) urinishlar chaqiruvchi tomonidan allaqachon band qilingan;
 * bu yerda raqam bo'yicha bazadagi hisob (`staff.failed_attempts`) band qilinadi.
 */
export async function loginStaff(
  ctx: StaffAuthContext,
  staff: StaffWithDealership,
  pin: string,
  now: number,
  phoneIpLimitHit: boolean,
  hooks: { releaseMemory: () => void; onSuccess: () => void },
  trusted = false,
) {
  // Ishonchli qurilma (shu xodimning refresh tokeni bor) raqam blokidan ozod va hisobga yozilmaydi.
  const reserved = trusted
    ? TRUSTED_RESERVATION
    : await reservePhoneAttempt(
        ctx.prisma,
        staff.id,
        now,
        MAX_FAILED_ATTEMPTS_PER_PHONE,
        'staff',
      );
  if (!reserved) {
    hooks.releaseMemory();
    const until = staff.lockedUntil?.getTime() ?? now + LOCK_DURATION_MS;
    throw phoneLockedFor(remainingLockMinutes(Math.max(until, now), now));
  }

  const isMatch = await bcrypt.compare(pin, staff.passwordHash);
  if (!isMatch) {
    if (justLocked(reserved, now)) {
      ctx.onLocked?.({
        dealershipId: staff.dealershipId,
        who: { kind: 'staff', name: staff.name },
        lockedUntil: reserved.lockedUntil!,
        now,
      }).catch(() => null);
      throw phoneLockedFor(
        remainingLockMinutes(new Date(reserved.lockedUntil!).getTime(), now),
      );
    }
    if (phoneIpLimitHit) throw phoneJustLocked();
    throw invalidCredentials();
  }
  hooks.onSuccess();

  // PIN to'g'ri: holat (salon o'chirilgan/bloklangan/obuna, xodim bloklangan) faqat PIN'ni bilganga aytiladi.
  if (!staff.dealership.isActive) throw invalidCredentials();
  const accessError =
    dealershipAccessError(staff.dealership, new Date(now)) ??
    (staff.isActive ? null : staffBlockedError());
  // Ishonchli qurilmadan kirish begona urinishlar blokini olib tashlamaydi (hujum davom etsa, blok o'sadi).
  const reset = trusted ? {} : { failedAttempts: 0, lockedUntil: null, lockCount: 0 };
  await ctx.prisma.staff.update({
    where: { id: staff.id },
    data: accessError ? reset : { ...reset, lastLoginAt: new Date(now) },
  });
  if (accessError) throw accessError;

  const tokens = await issueStaffSession(ctx, staff);
  return {
    ...staffProfile(staff, new Date(now)),
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_in: tokens.expires_in,
  };
}

/** Refresh: xodim bloklangan bo'lsa 401 (ilova chiqaradi), salon bloklangan/obuna tugagan bo'lsa 403. */
export async function refreshStaffSession(
  ctx: StaffAuthContext,
  stored: { id: string; staffId: string | null },
) {
  const staff = await ctx.prisma.staff.findUnique({
    where: { id: stored.staffId ?? '' },
    include: { dealership: true },
  });
  if (!staff || !staff.dealership.isActive) {
    throw new UnauthorizedException({
      code: 'TOKEN_EXPIRED',
      message: 'Kirish sessiyasi tugagan, iltimos qayta kiring',
    });
  }
  if (!staff.isActive) {
    throw new UnauthorizedException({
      code: 'STAFF_BLOCKED',
      message: 'Akkauntingiz bloklangan. Salon egasiga murojaat qiling',
    });
  }
  assertDealershipAccess(staff.dealership);

  await ctx.prisma.refreshToken.update({
    where: { id: stored.id },
    data: { revokedAt: new Date() },
  });
  const tokens = await issueStaffSession(ctx, staff);
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_in: tokens.expires_in,
  };
}

export async function getStaffMe(ctx: StaffAuthContext, staffId: string) {
  const staff = await ctx.prisma.staff.findUnique({
    where: { id: staffId },
    include: { dealership: true },
  });
  if (!staff) {
    throw new NotFoundException({
      code: 'STAFF_NOT_FOUND',
      message: 'Foydalanuvchi topilmadi',
    });
  }
  return staffProfile(staff);
}

/** Xodim o'z PIN'ini almashtiradi: boshqa qurilmalardagi sessiyalari yopiladi. */
export async function changeStaffPassword(
  ctx: StaffAuthContext,
  staffId: string,
  dto: { old_password: string; new_password: string },
) {
  const staff = await ctx.prisma.staff.findUnique({ where: { id: staffId } });
  if (!staff) {
    throw new NotFoundException({
      code: 'STAFF_NOT_FOUND',
      message: 'Foydalanuvchi topilmadi',
    });
  }

  const now = Date.now();
  const attempt = changePasswordAttemptsMap.get(staffId);
  if (attempt?.lockedUntil && now < attempt.lockedUntil) {
    throw tooManyAttempts(
      `Juda koʻp xato urinishlar. ${remainingLockMinutes(attempt.lockedUntil, now)} daqiqadan soʻng qayta urinib koʻring`,
    );
  }
  if (!(await bcrypt.compare(dto.old_password, staff.passwordHash))) {
    const attempts = (attempt?.lockedUntil ? 0 : attempt?.attempts || 0) + 1;
    changePasswordAttemptsMap.set(staffId, {
      attempts,
      lockedUntil:
        attempts >= MAX_FAILED_ATTEMPTS ? now + LOCK_DURATION_MS : undefined,
    });
    throw new UnprocessableEntityException({
      code: 'INVALID_OLD_PASSWORD',
      message: 'Eski parol notoʻgʻri',
    });
  }
  changePasswordAttemptsMap.delete(staffId);

  const changedAt = new Date(now);
  const passwordHash = await bcrypt.hash(dto.new_password, 10);
  await ctx.prisma.$transaction([
    ctx.prisma.staff.update({
      where: { id: staffId },
      data: { passwordHash, passwordChangedAt: changedAt },
    }),
    ctx.prisma.refreshToken.updateMany({
      where: { staffId, revokedAt: null },
      data: { revokedAt: changedAt },
    }),
  ]);
  const tokens = await issueStaffSession(ctx, {
    ...staff,
    passwordChangedAt: changedAt,
  });
  return {
    message: 'Parol muvaffaqiyatli oʻzgartirildi',
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_in: tokens.expires_in,
  };
}
