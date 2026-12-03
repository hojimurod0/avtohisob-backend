import {
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { AppConfigService } from '../../config/app-config.service.js';

export interface TokenPayload {
  sub: string;
  phone: string;
  role: string;
  dealership_id: string;
  /** Parol versiyasi: parol oxirgi almashgan payt (ms), almashmagan bo'lsa 0. Eski sessiyalarni aniq yopish uchun. */
  pv?: number;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: AppConfigService,
  ) {}

  async generateAccessToken(payload: TokenPayload): Promise<string> {
    try {
      const expiresIn = this.configService.jwt
        .accessTokenExpiresIn as JwtSignOptions['expiresIn'];

      return await this.jwtService.signAsync(payload, {
        secret: this.configService.jwt.accessTokenSecret,
        expiresIn,
      });
    } catch (error: any) {
      throw new InternalServerErrorException(
        `Access tokenni yaratishda xatolik: ${error.message}`,
      );
    }
  }

  async generateRefreshToken(payload: TokenPayload): Promise<string> {
    try {
      const expiresIn = this.configService.jwt
        .refreshTokenExpiresIn as JwtSignOptions['expiresIn'];

      // jwtid: bir soniyada ikki marta kirilganda ham refresh token takrorlanmasin
      // (bazada token_hash unikal — takror bo'lsa login 500 xato berardi).
      return await this.jwtService.signAsync(payload, {
        secret: this.configService.jwt.refreshTokenSecret,
        expiresIn,
        jwtid: randomUUID(),
      });
    } catch (error: any) {
      throw new InternalServerErrorException(
        `Refresh tokenni yaratishda xatolik: ${error.message}`,
      );
    }
  }

  async generateTokens(payload: TokenPayload): Promise<AuthTokens> {
    const accessToken = await this.generateAccessToken(payload);
    const refreshToken = await this.generateRefreshToken(payload);

    const expiresInSeconds = this.configService.parseDurationToSeconds(
      this.configService.jwt.accessTokenExpiresIn,
      86400,
    );

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: expiresInSeconds,
    };
  }

  async verifyAccessToken(token: string): Promise<TokenPayload> {
    try {
      return await this.jwtService.verifyAsync<TokenPayload>(token, {
        secret: this.configService.jwt.accessTokenSecret,
      });
    } catch {
      throw new UnauthorizedException(
        'Access token yaroqsiz yoki muddati oʻtgan',
      );
    }
  }

  async verifyRefreshToken(token: string): Promise<TokenPayload> {
    try {
      return await this.jwtService.verifyAsync<TokenPayload>(token, {
        secret: this.configService.jwt.refreshTokenSecret,
      });
    } catch {
      throw new UnauthorizedException(
        'Refresh token yaroqsiz yoki muddati oʻtgan',
      );
    }
  }
}
