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
    const rawSub = (payload as any)?.sub;
    const subStr = typeof rawSub === 'string' ? rawSub : String(rawSub || '');

    // Agar token eski int ID bo'lsa (masalan 1) yoki bo'sh bo'lsa, toza 401 qaytaramiz
    if (!subStr || /^\d+$/.test(subStr)) {
      throw new UnauthorizedException({
        code: 'TOKEN_OUTDATED',
        message: 'Kirish sessiyasi eskirgan. Iltimos, qayta tizimga kiring',
      });
    }

    const dealership = await this.prismaService.dealership.findUnique({
      where: { id: subStr },
    });

    if (!dealership || !dealership.isActive) {
      throw new UnauthorizedException({
        code: 'DEALERSHIP_NOT_FOUND',
        message: 'Diler topilmadi yoki faol emas',
      });
    }

    // Parol almashgandan oldin berilgan token — boshqa qurilmalardagi eski sessiyalar yopiladi.
    const issuedAt = Number((payload as any)?.iat || 0);
    if (
      dealership.passwordChangedAt &&
      issuedAt < Math.floor(dealership.passwordChangedAt.getTime() / 1000)
    ) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Parol oʻzgartirilgan. Iltimos, qayta tizimga kiring',
      });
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
