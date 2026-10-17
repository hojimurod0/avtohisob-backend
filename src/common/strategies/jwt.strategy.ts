import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../modules/prisma/prisma.service.js';
import { TokenPayload } from '../services/token.service.js';
import { AppConfigService } from '../../config/app-config.service.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly prismaService: PrismaService,
    configService: AppConfigService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.jwt.accessTokenSecret,
    });
  }

  async validate(payload: TokenPayload) {
    const dealership = await this.prismaService.dealership.findUnique({
      where: { id: payload.sub },
    });

    if (!dealership || !dealership.isActive) {
      throw new UnauthorizedException('Diler topilmadi yoki faol emas');
    }

    return {
      id: dealership.id,
      dealershipId: dealership.id,
      dealership_id: dealership.id,
      phone: dealership.phone,
      role: (dealership.role || 'OWNER').toUpperCase(),
      name: dealership.name,
      isActive: dealership.isActive,
    };
  }
}
