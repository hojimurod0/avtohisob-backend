import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { TokenService } from '../../common/services/token.service.js';
import { normalizePhone } from '../../common/helpers/format.helper.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshDto } from './dto/refresh.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';

interface PhoneAttemptState {
  attempts: number;
  lockedUntil?: number;
}

export const phoneAttemptsMap = new Map<string, PhoneAttemptState>();

/** Parol almashtirishda eski parolni taxmin qilishga qarshi: diler bo'yicha 5 xato → 15 daqiqa. */
export const changePasswordAttemptsMap = new Map<string, PhoneAttemptState>();

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenService: TokenService,
  ) {}

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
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
    const existing = await this.prisma.dealership.findUnique({
      where: { phone },
    });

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

    const tokens = await this.tokenService.generateTokens({
      sub: dealership.id,
      phone: dealership.phone,
      role: 'owner',
      dealership_id: dealership.id,
    });

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.prisma.refreshToken.create({
      data: {
        dealershipId: dealership.id,
        tokenHash: this.hashToken(tokens.refresh_token),
        expiresAt,
      },
    });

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
   * Telefon va 4 xonali PIN bilan kirish
   */
  async login(dto: LoginDto) {
    const phone = normalizePhone(dto.phone);
    const now = Date.now();

    const memAttempt = phoneAttemptsMap.get(phone);
    if (memAttempt?.lockedUntil && now < memAttempt.lockedUntil) {
      const remainingMinutes = Math.max(
        1,
        Math.ceil((memAttempt.lockedUntil - now) / 60000),
      );

      throw new HttpException(
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: `Juda koʻp xato urinishlar. Telefon raqami ${remainingMinutes} daqiqaga bloklandi`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const dealership = await this.prisma.dealership.findUnique({
      where: { phone },
    });

    // Check brute force lockout
    if (dealership?.lockedUntil && new Date() < dealership.lockedUntil) {
      const remainingMinutes = Math.max(
        1,
        Math.ceil((dealership.lockedUntil.getTime() - now) / 60000),
      );

      throw new HttpException(
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: `Juda koʻp xato urinishlar. Telefon raqami ${remainingMinutes} daqiqaga bloklandi`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!dealership || !dealership.isActive) {
      const cur = phoneAttemptsMap.get(phone) || { attempts: 0 };
      cur.attempts += 1;
      if (cur.attempts >= 5) {
        cur.lockedUntil = now + 15 * 60 * 1000;
        phoneAttemptsMap.set(phone, cur);

        throw new HttpException(
          {
            code: 'TOO_MANY_ATTEMPTS',
            message:
              'Juda koʻp xato urinishlar. Telefon raqami 15 daqiqaga bloklandi',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      phoneAttemptsMap.set(phone, cur);

      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Telefon yoki parol notoʻgʻri',
      });
    }

    const isMatch = await bcrypt.compare(dto.password, dealership.passwordHash);

    if (!isMatch) {
      const newAttempts = dealership.failedAttempts + 1;
      const lockedUntil =
        newAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;

      await this.prisma.dealership.update({
        where: { id: dealership.id },
        data: {
          failedAttempts: newAttempts,
          lockedUntil,
        },
      });

      if (newAttempts >= 5) {
        throw new HttpException(
          {
            code: 'TOO_MANY_ATTEMPTS',
            message:
              'Juda koʻp xato urinishlar. Telefon raqami 15 daqiqaga bloklandi',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Telefon yoki parol notoʻgʻri',
      });
    }

    phoneAttemptsMap.delete(phone);
    // Reset failed attempts on success
    if (dealership.failedAttempts > 0 || dealership.lockedUntil) {
      await this.prisma.dealership.update({
        where: { id: dealership.id },
        data: {
          failedAttempts: 0,
          lockedUntil: null,
        },
      });
    }

    const roleLower = String(dealership.role).toLowerCase();

    const tokens = await this.tokenService.generateTokens({
      sub: dealership.id,
      phone: dealership.phone,
      role: roleLower,
      dealership_id: dealership.id,
    });

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.prisma.refreshToken.create({
      data: {
        dealershipId: dealership.id,
        tokenHash: this.hashToken(tokens.refresh_token),
        expiresAt,
      },
    });

    return {
      id: dealership.id,
      name: dealership.name,
      phone: dealership.phone,
      role: roleLower,
      dealership_id: dealership.id,
      dealership_name: dealership.name,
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

      const tokenHash = this.hashToken(dto.refresh_token);
      const stored = await this.prisma.refreshToken.findUnique({
        where: { tokenHash },
        include: { dealership: true },
      });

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

      // Revoke old token
      await this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      });

      const roleLower = String(stored.dealership.role).toLowerCase();
      const tokens = await this.tokenService.generateTokens({
        sub: stored.dealership.id,
        phone: stored.dealership.phone,
        role: roleLower,
        dealership_id: stored.dealership.id,
      });

      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await this.prisma.refreshToken.create({
        data: {
          dealershipId: stored.dealership.id,
          tokenHash: this.hashToken(tokens.refresh_token),
          expiresAt,
        },
      });

      return {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_in: tokens.expires_in,
      };
    } catch (err: any) {
      if (err instanceof UnauthorizedException) throw err;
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
  async getMe(dealershipId: string) {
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
      dealership_id: dealership.id,
      dealership_name: dealership.name,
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
      const tokenHash = this.hashToken(refreshToken);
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
  async changePassword(dealershipId: string, dto: ChangePasswordDto) {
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
      const remainingMinutes = Math.max(
        1,
        Math.ceil((attempt.lockedUntil - now) / 60000),
      );
      throw new HttpException(
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: `Juda koʻp xato urinishlar. ${remainingMinutes} daqiqadan soʻng qayta urinib koʻring`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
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
        lockedUntil: attempts >= 5 ? now + 15 * 60 * 1000 : undefined,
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
    const changedAt = new Date(Math.floor(now / 1000) * 1000);
    await this.prisma.$transaction([
      this.prisma.dealership.update({
        where: { id: dealershipId },
        data: { passwordHash: newHash, passwordChangedAt: changedAt },
      }),
      this.prisma.refreshToken.updateMany({
        where: { dealershipId, revokedAt: null },
        data: { revokedAt: changedAt },
      }),
    ]);

    const roleLower = String(dealership.role).toLowerCase();
    const tokens = await this.tokenService.generateTokens({
      sub: dealership.id,
      phone: dealership.phone,
      role: roleLower,
      dealership_id: dealership.id,
    });
    await this.prisma.refreshToken.create({
      data: {
        dealershipId: dealership.id,
        tokenHash: this.hashToken(tokens.refresh_token),
        expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000),
      },
    });

    return {
      message: 'Parol muvaffaqiyatli oʻzgartirildi',
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_in: tokens.expires_in,
    };
  }
}
