import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
  Optional,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { TokenService } from '../../common/services/token.service.js';
import { normalizePhone } from '../../common/helpers/format.helper.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshDto } from './dto/refresh.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import type { AuthUser } from '../../common/helpers/staff-access.helper.js';
import {
  changeStaffPassword,
  getStaffMe,
  loginStaff,
  refreshStaffSession,
  type StaffAuthContext,
} from './staff-auth.js';
import {
  LOCK_DURATION_MS,
  MAX_FAILED_ATTEMPTS,
  MAX_FAILED_ATTEMPTS_PER_IP,
  changePasswordAttemptsMap,
  invalidCredentials,
  ipAttemptsMap,
  ipLockedFor,
  lockedUntilOf,
  phoneAttemptsMap,
  phoneIpKey,
  phoneJustLocked,
  phoneLockedFor,
  recordFailure,
  releaseFailure,
  remainingLockMinutes,
  reservePhoneAttempt,
  tooManyAttempts,
  TRUSTED_RESERVATION,
  justLocked,
  type LoginLockAlert,
} from './auth-lockout.js';
import {
  assertDealershipAccess,
  dealershipAccessError,
  subscriptionInfo,
} from './dealership-access.js';
import {
  REFRESH_TOKEN_TTL_MS,
  hashToken,
  isTrustedDevice,
  issueSession,
} from './auth-tokens.js';
import { NotificationsService } from '../notifications/notifications.service.js';

// Testlar va boshqa modullar shu yerdan import qiladi.
export {
  changePasswordAttemptsMap,
  ipAttemptsMap,
  phoneAttemptsMap,
  type PhoneAttemptState,
} from './auth-lockout.js';

/**
 * Kirish: ro'yxatdan o'tish, PIN bilan kirish, tokenni yangilash, chiqish va parolni almashtirish.
 * Xato urinishlar bloki `auth-lockout`, tokenlar va ularning xeshi `auth-tokens` faylida.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenService: TokenService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private get staffCtx(): StaffAuthContext {
    return {
      prisma: this.prisma,
      tokenService: this.tokenService,
      onLocked: (a) => this.notifyLocked(a),
    };
  }

  /** Raqam bloklandi: salon egasiga push (bo'lsa) va ilova ichidagi bildirishnoma. Xatosi loginni buzmaydi. */
  private async notifyLocked(alert: LoginLockAlert) {
    try {
      await this.notifications?.notifyLoginLocked(alert);
    } catch (e) {
      this.logger.warn(`Login blok bildirishnomasi yuborilmadi: ${(e as Error)?.message}`);
    }
  }

  /**
   * 3.3. POST /auth/register
   * Yangi diler yaratish
   */
  async register(dto: RegisterDto) {
    // Yangi dilerlarni administrator qo'shadi. Production'da ochiq ro'yxatdan o'tish yopiq
    // (kerak bo'lsa vaqtincha ALLOW_REGISTRATION=true).
    const isProd = (process.env.NODE_ENV || '').trim() === 'production';
    if (isProd && (process.env.ALLOW_REGISTRATION || '').trim() !== 'true') {
      throw new ForbiddenException({
        code: 'REGISTRATION_DISABLED',
        message: 'Roʻyxatdan oʻtish yopiq. Administrator bilan bogʻlaning',
      });
    }

    const phone = normalizePhone(dto.phone);
    const existing =
      (await this.prisma.dealership.findUnique({ where: { phone } })) ??
      (await this.prisma.staff.findUnique({ where: { phone } }));

    if (existing) {
      throw new ConflictException({
        code: 'PHONE_ALREADY_EXISTS',
        message: 'Ushbu telefon raqami allaqachon roʻyxatdan oʻtgan',
      });
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const dealershipName = dto.dealership_name || dto.name;

    const dealership = await this.prisma.dealership.create({
      data: {
        name: dealershipName,
        phone,
        passwordHash,
        role: 'OWNER',
        isActive: true,
      },
    });

    const tokens = await issueSession(
      this.prisma,
      this.tokenService,
      dealership,
      'owner',
    );

    return {
      id: dealership.id,
      name: dealership.name,
      phone: dealership.phone,
      role: 'owner',
      dealership_id: dealership.id,
      dealership_name: dealership.name,
      token: tokens.access_token,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_in: tokens.expires_in,
    };
  }

  /**
   * 3.3. POST /auth/login
   * Telefon va 4 xonali PIN bilan kirish.
   * `ip` — mijozning haqiqiy IP manzili (nginx orqasida `trust proxy` bilan); urinishlar telefon+IP bo'yicha cheklanadi.
   */
  async login(dto: LoginDto, ip = 'unknown') {
    const phone = normalizePhone(dto.phone);
    const now = Date.now();
    const key = phoneIpKey(phone, ip);

    // Shu raqam akkauntining amaldagi refresh tokeni bor qurilma — ishonchli: IP va raqam bloklaridan
    // ozod (begona hujum yoki umumiy IP egasini bloklab qo'ymasin). Telefon+IP qavati unga ham amal qiladi.
    const trusted = await isTrustedDevice(this.prisma, dto.refresh_token, phone, now);

    const ipLock = trusted ? null : lockedUntilOf(ipAttemptsMap, ip, now);
    if (ipLock) throw ipLockedFor(remainingLockMinutes(ipLock, now));

    const phoneIpLock = lockedUntilOf(phoneAttemptsMap, key, now);
    if (phoneIpLock) {
      throw phoneLockedFor(remainingLockMinutes(phoneIpLock, now));
    }

    // Urinish PIN tekshirilishidan oldin band qilinadi (sinxron — parallel so'rovlar chegaradan oshmaydi).
    if (!trusted) recordFailure(ipAttemptsMap, ip, MAX_FAILED_ATTEMPTS_PER_IP, now);
    const phoneIpLimitHit = recordFailure(
      phoneAttemptsMap,
      key,
      MAX_FAILED_ATTEMPTS,
      now,
    );
    const releaseIp = () => {
      if (!trusted) releaseFailure(ipAttemptsMap, ip, MAX_FAILED_ATTEMPTS_PER_IP);
    };
    const releaseMemory = () => {
      releaseIp();
      releaseFailure(phoneAttemptsMap, key, MAX_FAILED_ATTEMPTS);
    };

    const dealership = await this.prisma.dealership.findUnique({
      where: { phone },
    });

    // Telefon egalarda topilmasa — xodimlar orasidan (telefon butun tizimda yagona).
    if (!dealership) {
      const staff = await this.prisma.staff.findUnique({
        where: { phone },
        include: { dealership: true },
      });
      if (staff) {
        return loginStaff(this.staffCtx, staff, dto.password, now, phoneIpLimitHit, {
          releaseMemory,
          onSuccess: () => {
            phoneAttemptsMap.delete(key);
            releaseIp();
          },
        }, trusted);
      }
    }

    if (!dealership || !dealership.isActive) {
      if (phoneIpLimitHit) throw phoneJustLocked();
      throw invalidCredentials();
    }

    // Raqam bo'yicha urinish bazada atomik band qilinadi; raqam barcha IP'lardan bloklangan bo'lsa — 429.
    const reserved = trusted
      ? TRUSTED_RESERVATION
      : await reservePhoneAttempt(this.prisma, dealership.id, now);
    if (!reserved) {
      releaseMemory();
      const until = dealership.lockedUntil?.getTime() ?? now + LOCK_DURATION_MS;
      throw phoneLockedFor(remainingLockMinutes(Math.max(until, now), now));
    }

    const isMatch = await bcrypt.compare(dto.password, dealership.passwordHash);

    if (!isMatch) {
      // Raqam hozirgina bloklandi (15 daq → 1 soat → 24 soat): egasiga xabar.
      if (justLocked(reserved, now)) {
        void this.notifyLocked({
          dealershipId: dealership.id,
          who: { kind: 'owner' },
          lockedUntil: reserved.lockedUntil!,
          now,
        });
        throw phoneLockedFor(
          remainingLockMinutes(new Date(reserved.lockedUntil!).getTime(), now),
        );
      }
      if (phoneIpLimitHit) throw phoneJustLocked();
      throw invalidCredentials();
    }

    phoneAttemptsMap.delete(key);
    releaseIp();

    // PIN to'g'ri: xato hisobi nolga tushadi. Bloklangan / muddati o'tgan dilerga 403
    // (holat faqat PIN'ni bilgan odamga ko'rsatiladi).
    const accessError = dealershipAccessError(dealership, new Date(now));
    // Ishonchli qurilmadan kirish begona urinishlar blokini olib tashlamaydi (hujum davom etsa, blok o'sadi).
    const reset = trusted ? {} : { failedAttempts: 0, lockedUntil: null, lockCount: 0 };
    await this.prisma.dealership.update({
      where: { id: dealership.id },
      data: accessError ? reset : { ...reset, lastLoginAt: new Date(now) },
    });
    if (accessError) throw accessError;

    const roleLower = String(dealership.role).toLowerCase();
    const tokens = await issueSession(
      this.prisma,
      this.tokenService,
      dealership,
      roleLower,
    );

    return {
      id: dealership.id,
      name: dealership.name,
      phone: dealership.phone,
      role: roleLower,
      dealership_id: dealership.id,
      dealership_name: dealership.name,
      subscription: subscriptionInfo(dealership.paidUntil, new Date(now)),
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_in: tokens.expires_in,
    };
  }

  /**
   * 3.3. POST /auth/refresh
   * Yangi access token olish
   */
  async refresh(dto: RefreshDto) {
    try {
      await this.tokenService.verifyRefreshToken(dto.refresh_token);

      const tokenHash = hashToken(dto.refresh_token);
      const stored = await this.prisma.refreshToken.findUnique({
        where: { tokenHash },
        include: { dealership: true },
      });

      if (stored?.staffId && !stored.revokedAt && new Date() <= stored.expiresAt) {
        return await refreshStaffSession(this.staffCtx, stored);
      }

      if (
        !stored ||
        stored.revokedAt ||
        new Date() > stored.expiresAt ||
        !stored.dealership.isActive
      ) {
        throw new UnauthorizedException({
          code: 'TOKEN_EXPIRED',
          message: 'Kirish sessiyasi tugagan, iltimos qayta kiring',
        });
      }

      // Bloklangan / obunasi tugagan: 403, refresh token bekor qilinmaydi (blokdan chiqqach ishlayveradi).
      assertDealershipAccess(stored.dealership);

      // Revoke old token
      await this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      });

      const roleLower = String(stored.dealership.role).toLowerCase();
      const tokens = await issueSession(
        this.prisma,
        this.tokenService,
        stored.dealership,
        roleLower,
      );

      return {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_in: tokens.expires_in,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      if (err instanceof ForbiddenException) throw err;
      throw new UnauthorizedException({
        code: 'INVALID_TOKEN',
        message: 'Kirish sessiyasi tugagan, iltimos qayta kiring',
      });
    }
  }

  /**
   * 3.3. GET /auth/me
   * Joriy diler ma'lumotlari
   */
  async getMe(dealershipId: string, user?: AuthUser) {
    if (user?.isStaff) return getStaffMe(this.staffCtx, user.userId);
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
    });

    if (!dealership) {
      throw new NotFoundException({
        code: 'DEALERSHIP_NOT_FOUND',
        message: 'Dilerlik maʼlumotlari topilmadi',
      });
    }

    return {
      id: dealership.id,
      name: dealership.name,
      phone: dealership.phone,
      role: String(dealership.role).toLowerCase(),
      owner_name: dealership.ownerName ?? null,
      dealership_id: dealership.id,
      dealership_name: dealership.name,
      subscription: subscriptionInfo(dealership.paidUntil),
    };
  }

  /**
   * 3.3. POST /auth/logout
   */
  async logout(
    dealershipId: string,
    refreshToken?: string,
    deviceToken?: string,
  ) {
    if (refreshToken) {
      const tokenHash = hashToken(refreshToken);
      await this.prisma.refreshToken
        .updateMany({
          where: { dealershipId, tokenHash },
          data: { revokedAt: new Date() },
        })
        .catch(() => null);
    }

    if (deviceToken) {
      await this.prisma.deviceToken
        .deleteMany({
          where: { token: deviceToken },
        })
        .catch(() => null);
    }

    return { message: 'Tizimdan muvaffaqiyatli chiqildi' };
  }

  /**
   * 3.3. PUT /auth/password
   * 4 xonali PIN ni o'zgartirish
   */
  async changePassword(
    dealershipId: string,
    dto: ChangePasswordDto,
    user?: AuthUser,
  ) {
    if (user?.isStaff) {
      return changeStaffPassword(this.staffCtx, user.userId, dto);
    }
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
    });

    if (!dealership) {
      throw new NotFoundException({
        code: 'DEALERSHIP_NOT_FOUND',
        message: 'Dilerlik topilmadi',
      });
    }

    const now = Date.now();
    const attempt = changePasswordAttemptsMap.get(dealershipId);
    if (attempt?.lockedUntil && now < attempt.lockedUntil) {
      const remainingMinutes = remainingLockMinutes(attempt.lockedUntil, now);
      throw tooManyAttempts(
        `Juda koʻp xato urinishlar. ${remainingMinutes} daqiqadan soʻng qayta urinib koʻring`,
      );
    }

    const isMatch = await bcrypt.compare(
      dto.old_password,
      dealership.passwordHash,
    );
    if (!isMatch) {
      const attempts = (attempt?.lockedUntil ? 0 : attempt?.attempts || 0) + 1;
      changePasswordAttemptsMap.set(dealershipId, {
        attempts,
        lockedUntil:
          attempts >= MAX_FAILED_ATTEMPTS ? now + LOCK_DURATION_MS : undefined,
      });
      // 401 emas: ilovalar 401 ni "sessiya tugadi" deb tushunib, foydalanuvchini tizimdan chiqaradi.
      throw new UnprocessableEntityException({
        code: 'INVALID_OLD_PASSWORD',
        message: 'Eski parol notoʻgʻri',
      });
    }
    changePasswordAttemptsMap.delete(dealershipId);

    // Parol va barcha sessiyalar bitta tranzaksiyada: boshqa qurilmalar qayta kirishi kerak bo'ladi,
    // shu qurilma esa javobdagi yangi tokenlar bilan ishlashda davom etadi.
    const newHash = await bcrypt.hash(dto.new_password, 10);
    // Aniq vaqt (ms): yangi tokenlar shu "parol versiyasi" bilan chiqadi, eskilari kichikroq versiyada qoladi.
    const changedAt = new Date(now);
    await this.prisma.$transaction([
      this.prisma.dealership.update({
        where: { id: dealershipId },
        data: { passwordHash: newHash, passwordChangedAt: changedAt },
      }),
      this.prisma.refreshToken.updateMany({
        // Faqat egasining sessiyalari: xodimlar o'z PIN'i bilan ishlashda davom etadi.
        where: { dealershipId, staffId: null, revokedAt: null },
        data: { revokedAt: changedAt },
      }),
    ]);

    const roleLower = String(dealership.role).toLowerCase();
    const tokens = await issueSession(
      this.prisma,
      this.tokenService,
      { ...dealership, passwordChangedAt: changedAt },
      roleLower,
      new Date(now + REFRESH_TOKEN_TTL_MS),
    );

    return {
      message: 'Parol muvaffaqiyatli oʻzgartirildi',
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_in: tokens.expires_in,
    };
  }
}
