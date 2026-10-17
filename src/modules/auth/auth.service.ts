import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { AppConfigService } from '../../config/app-config.service.js';
import { TokenService } from '../../common/services/token.service.js';
import { SmsService } from '../../common/services/sms.service.js';
import { OtpGenerator } from '../../common/helpers/otp-generator.helper.js';
import { normalizePhone } from '../../common/helpers/formatters.helper.js';
import { SendOtpDto } from './dto/send-otp.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: AppConfigService,
    private readonly tokenService: TokenService,
    private readonly smsService: SmsService,
  ) {}

  /**
   * 1. Send OTP verification code
   */
  async sendOtp(dto: SendOtpDto) {
    const phone = normalizePhone(dto.phone);
    const oneHourAgo = new Date(Date.now() - 3600 * 1000);

    // Rate limiting: 1 hour OTP request count
    const hourlyCount = await this.prisma.otpCode.count({
      where: {
        phone,
        createdAt: { gte: oneHourAgo },
      },
    });

    if (hourlyCount >= this.configService.otp.maxPerHour) {
      throw new BadRequestException({
        code: 'OTP_LIMIT_EXCEEDED',
        message: 'auth.otp_limit_exceeded',
      });
    }

    // Cooldown interval check
    const lastOtp = await this.prisma.otpCode.findFirst({
      where: { phone },
      orderBy: { createdAt: 'desc' },
    });

    if (lastOtp) {
      const secondsSinceLast =
        (Date.now() - new Date(lastOtp.createdAt).getTime()) / 1000;
      if (secondsSinceLast < this.configService.otp.resendIntervalSeconds) {
        const waitSeconds = Math.ceil(
          this.configService.otp.resendIntervalSeconds - secondsSinceLast,
        );
        throw new BadRequestException({
          code: 'OTP_WAIT_RESEND',
          message: 'auth.otp_wait_resend',
          details: { waitSeconds },
        });
      }
    }

    const code = OtpGenerator.generate(this.configService.otp.codeLength);
    const expiresAt = new Date(
      Date.now() + this.configService.otp.expiresSeconds * 1000,
    );

    await this.prisma.otpCode.create({
      data: {
        phone,
        code,
        expiresAt,
      },
    });

    await this.smsService.sendOtp(phone, code);

    return {
      phone,
      expiresInSeconds: this.configService.otp.expiresSeconds,
      resendAvailableInSeconds: this.configService.otp.resendIntervalSeconds,
    };
  }

  /**
   * 2. Verify OTP code
   */
  async verifyOtp(dto: VerifyOtpDto) {
    const phone = normalizePhone(dto.phone);

    const otpRecord = await this.prisma.otpCode.findFirst({
      where: {
        phone,
        verified: false,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord) {
      throw new BadRequestException({
        code: 'OTP_INVALID',
        message: 'auth.otp_invalid',
      });
    }

    if (new Date() > otpRecord.expiresAt) {
      throw new BadRequestException({
        code: 'OTP_EXPIRED',
        message: 'auth.otp_expired',
      });
    }

    if (otpRecord.attempts >= this.configService.otp.maxVerifyAttempts) {
      throw new BadRequestException({
        code: 'OTP_MAX_ATTEMPTS',
        message: 'auth.otp_limit_exceeded',
      });
    }

    if (otpRecord.code !== dto.code) {
      await this.prisma.otpCode.update({
        where: { id: otpRecord.id },
        data: { attempts: { increment: 1 } },
      });

      throw new BadRequestException({
        code: 'OTP_INVALID',
        message: 'auth.otp_invalid',
      });
    }

    // Mark verified
    await this.prisma.otpCode.update({
      where: { id: otpRecord.id },
      data: { verified: true },
    });

    return {
      verified: true,
      phone,
    };
  }

  /**
   * 3. Register user
   */
  async register(dto: RegisterDto) {
    const phone = normalizePhone(dto.phone);

    const existingUser = await this.prisma.user.findUnique({
      where: { phone },
    });

    if (existingUser) {
      throw new ConflictException({
        code: 'PHONE_ALREADY_EXISTS',
        message: 'errors.PHONE_ALREADY_EXISTS',
      });
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    const user = await this.prisma.user.create({
      data: {
        phone,
        password: hashedPassword,
        fullName: dto.fullName,
        role: dto.role || 'BUYER',
      },
      select: {
        id: true,
        phone: true,
        fullName: true,
        role: true,
        status: true,
        avatar: true,
        createdAt: true,
      },
    });

    const tokens = await this.issueTokens(user);

    return {
      user,
      ...tokens,
    };
  }

  /**
   * 4. Login user
   */
  async login(dto: LoginDto) {
    const phone = normalizePhone(dto.phone);

    const user = await this.prisma.user.findUnique({
      where: { phone },
    });

    if (!user || !user.password) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'auth.invalid_credentials',
      });
    }

    const isMatch = await bcrypt.compare(dto.password, user.password);
    if (!isMatch) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'auth.invalid_credentials',
      });
    }

    if (user.status === 'BLOCKED') {
      throw new UnauthorizedException({
        code: 'USER_BLOCKED',
        message: 'auth.user_blocked',
      });
    }

    const tokens = await this.issueTokens(user);

    const { password: _password, ...userProfile } = user;

    return {
      user: userProfile,
      ...tokens,
    };
  }

  /**
   * 5. Refresh token
   */
  async refreshToken(dto: RefreshTokenDto) {
    try {
      await this.tokenService.verifyRefreshToken(dto.refreshToken);
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_TOKEN',
        message: 'errors.INVALID_TOKEN',
      });
    }

    const storedToken = await this.prisma.refreshToken.findUnique({
      where: { token: dto.refreshToken },
      include: { user: true },
    });

    if (!storedToken || storedToken.revoked || new Date() > storedToken.expiresAt) {
      throw new UnauthorizedException({
        code: 'TOKEN_EXPIRED',
        message: 'errors.TOKEN_EXPIRED',
      });
    }

    if (storedToken.user.status === 'BLOCKED') {
      throw new UnauthorizedException({
        code: 'USER_BLOCKED',
        message: 'auth.user_blocked',
      });
    }

    // Revoke previous token
    await this.prisma.refreshToken.update({
      where: { id: storedToken.id },
      data: { revoked: true },
    });

    // Issue new tokens
    const tokens = await this.issueTokens(storedToken.user);

    return tokens;
  }

  /**
   * 6. Logout user
   */
  async logout(userId: string, refreshToken?: string) {
    if (refreshToken) {
      await this.prisma.refreshToken.deleteMany({
        where: { token: refreshToken, userId },
      });
    } else {
      await this.prisma.refreshToken.deleteMany({
        where: { userId },
      });
    }

    return { success: true };
  }

  /**
   * Helper: Issue access & refresh tokens
   */
  private async issueTokens(user: { id: string; phone: string; role: string; status: string }) {
    const payload = {
      sub: user.id,
      phone: user.phone,
      role: user.role,
      status: user.status,
    };

    const accessToken = this.tokenService.generateAccessToken(payload);
    const { token: refreshToken, expiresAt } =
      this.tokenService.generateRefreshToken(payload);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        token: refreshToken,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: this.configService.jwt.accessTokenExpiresIn,
    };
  }
}
