import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfigService } from '../../config/app-config.service.js';
import { JwtPayload } from '../interfaces/common.interface.js';

@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: AppConfigService,
  ) {}

  generateAccessToken(payload: JwtPayload): string {
    return this.jwtService.sign(payload, {
      secret: this.configService.jwt.accessTokenSecret,
      expiresIn: this.configService.jwt.accessTokenExpiresIn as any,
    });
  }

  generateRefreshToken(payload: JwtPayload): {
    token: string;
    expiresAt: Date;
  } {
    const token = this.jwtService.sign(payload, {
      secret: this.configService.jwt.refreshTokenSecret,
      expiresIn: this.configService.jwt.refreshTokenExpiresIn as any,
    });

    const days = this.configService.jwt.refreshTokenExpiresDays || 30;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    return { token, expiresAt };
  }

  verifyAccessToken(token: string): Promise<JwtPayload> {
    return this.jwtService.verifyAsync(token, {
      secret: this.configService.jwt.accessTokenSecret,
    });
  }

  verifyRefreshToken(token: string): Promise<JwtPayload> {
    return this.jwtService.verifyAsync(token, {
      secret: this.configService.jwt.refreshTokenSecret,
    });
  }
}
