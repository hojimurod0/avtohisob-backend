import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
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
   * Yangi diler + owner yaratish
   */
  async register(dto: RegisterDto) {
    const phone = normalizePhone(dto.phone);
    const existing = await this.prisma.user.findUnique({
      where: { phone },
    });

    if (existing) {
      throw new ConflictException({
        code: 'PHONE_ALREADY_EXISTS',
        message: 'Ushbu telefon raqami allaqachon roʻyxatdan oʻtgan',
      });
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const result = await this.prisma.$transaction(async (tx) => {
      const dealership = await tx.dealership.create({
        data: {
          name: dto.dealership_name,
        },
      });

      const user = await tx.user.create({
        data: {
          dealershipId: dealership.id,
          name: dto.name,
          phone,
          passwordHash,
          role: 'OWNER' as any,
          isActive: true,
        },
      });

      return { dealership, user };
    });

    const tokens = await this.tokenService.generateTokens({
      sub: result.user.id,
      phone: result.user.phone,
      role: 'owner',
      dealership_id: result.dealership.id,
    });

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.prisma.refreshToken.create({
      data: {
        userId: result.user.id,
        tokenHash: this.hashToken(tokens.refresh_token),
        expiresAt,
      },
    });

    return {
      id: result.user.id,
      name: result.user.name,
      phone: result.user.phone,
      role: 'owner',
      dealership_id: result.dealership.id,
      dealership_name: result.dealership.name,
      token: tokens.access_token,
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
    const user = await this.prisma.user.findUnique({
      where: { phone },
      include: { dealership: true },
    });

    // Check brute force lockout
    if (user?.lockedUntil && new Date() < user.lockedUntil) {
      const remainingMinutes = Math.ceil(
        (user.lockedUntil.getTime() - Date.now()) / (60 * 1000),
      );

      throw new HttpException(
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: `Juda koʻp xato urinishlar. Iltimos, ${remainingMinutes} daqiqadan soʻng qayta urining`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!user || !user.isActive) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Telefon yoki parol notoʻgʻri',
      });
    }

    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);

    if (!isMatch) {
      const newAttempts = user.failedAttempts + 1;
      const lockedUntil =
        newAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;

      await this.prisma.user.update({
        where: { id: user.id },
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

    // Reset failed attempts on success
    if (user.failedAttempts > 0 || user.lockedUntil) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedAttempts: 0,
          lockedUntil: null,
        },
      });
    }

    const roleLower = String(user.role).toLowerCase();

    const tokens = await this.tokenService.generateTokens({
      sub: user.id,
      phone: user.phone,
      role: roleLower,
      dealership_id: user.dealershipId,
    });

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hashToken(tokens.refresh_token),
        expiresAt,
      },
    });

    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: roleLower,
      dealership_id: user.dealershipId,
      dealership_name: user.dealership.name,
      token: tokens.access_token,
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
        include: { user: { include: { dealership: true } } },
      });

      if (
        !stored ||
        stored.revokedAt ||
        new Date() > stored.expiresAt ||
        !stored.user.isActive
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

      const roleLower = String(stored.user.role).toLowerCase();
      const tokens = await this.tokenService.generateTokens({
        sub: stored.user.id,
        phone: stored.user.phone,
        role: roleLower,
        dealership_id: stored.user.dealershipId,
      });

      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await this.prisma.refreshToken.create({
        data: {
          userId: stored.user.id,
          tokenHash: this.hashToken(tokens.refresh_token),
          expiresAt,
        },
      });

      return {
        token: tokens.access_token,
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
   * Joriy foydalanuvchi ma'lumotlari
   */
  async getMe(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { dealership: true },
    });

    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Foydalanuvchi topilmadi',
      });
    }

    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: String(user.role).toLowerCase(),
      dealership_id: user.dealershipId,
      dealership_name: user.dealership.name,
    };
  }

  /**
   * 3.3. POST /auth/logout
   */
  async logout(userId: number, refreshToken?: string, deviceToken?: string) {
    if (refreshToken) {
      const tokenHash = this.hashToken(refreshToken);
      await this.prisma.refreshToken
        .updateMany({
          where: { userId, tokenHash },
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
  async changePassword(userId: number, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Foydalanuvchi topilmadi',
      });
    }

    const isMatch = await bcrypt.compare(dto.old_password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Eski parol notoʻgʻri',
      });
    }

    const newHash = await bcrypt.hash(dto.new_password, 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: newHash },
    });

    return { message: 'Parol muvaffaqiyatli oʻzgartirildi' };
  }
}
