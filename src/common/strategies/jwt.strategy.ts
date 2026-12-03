import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../modules/prisma/prisma.service.js';
import { TokenPayload } from '../services/token.service.js';
import { AppConfigService } from '../../config/app-config.service.js';
import { isTokenRevokedByPasswordChange } from '../../modules/auth/auth-tokens.js';
import { assertDealershipAccess } from '../../modules/auth/dealership-access.js';
import {
  ROLE_OWNER,
  ROLE_STAFF,
  type AuthUser,
} from '../helpers/staff-access.helper.js';

/**
 * P-7: har so'rovda faqat tekshiruv va `AuthUser` uchun kerakli ustunlar
 * (parol hashi, sozlamalar va h.k. o'qilmaydi). Kesh ataylab YO'Q: blok,
 * obuna tugashi va parol/PIN almashishi keyingi so'rovdayoq kuchga kirishi kerak.
 */
const dealershipAuthSelect = {
  id: true,
  name: true,
  ownerName: true,
  phone: true,
  role: true,
  isActive: true,
  status: true,
  paidUntil: true,
  passwordChangedAt: true,
} as const;

const staffAuthSelect = {
  id: true,
  dealershipId: true,
  name: true,
  phone: true,
  isActive: true,
  passwordChangedAt: true,
  dealership: {
    select: { name: true, isActive: true, status: true, paidUntil: true },
  },
} as const;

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

  async validate(payload: TokenPayload & { iat?: number }) {
    const rawSub: unknown = payload?.sub;
    const subStr = typeof rawSub === 'string' ? rawSub : String(rawSub || '');

    // Agar token eski int ID bo'lsa (masalan 1) yoki bo'sh bo'lsa, toza 401 qaytaramiz
    if (!subStr || /^\d+$/.test(subStr)) {
      throw new UnauthorizedException({
        code: 'TOKEN_OUTDATED',
        message: 'Kirish sessiyasi eskirgan. Iltimos, qayta tizimga kiring',
      });
    }

    if (String(payload.role || '').toLowerCase() === 'staff') {
      return this.validateStaff(subStr, payload);
    }

    const dealership = await this.prismaService.dealership.findUnique({
      where: { id: subStr },
      select: dealershipAuthSelect,
    });

    if (!dealership || !dealership.isActive) {
      throw new UnauthorizedException({
        code: 'DEALERSHIP_NOT_FOUND',
        message: 'Diler topilmadi yoki faol emas',
      });
    }

    // Parol almashgandan oldin berilgan token — boshqa qurilmalardagi eski sessiyalar yopiladi.
    if (isTokenRevokedByPasswordChange(payload, dealership.passwordChangedAt)) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Parol oʻzgartirilgan. Iltimos, qayta tizimga kiring',
      });
    }

    // Bloklangan yoki obuna muddati o'tgan diler — har bir so'rovda 403 (ma'lumoti o'chmaydi).
    assertDealershipAccess(dealership);

    const role = String(dealership.role || 'OWNER').toUpperCase();
    const user: AuthUser = {
      id: dealership.id,
      userId: dealership.id,
      dealershipId: dealership.id,
      dealership_id: dealership.id,
      phone: dealership.phone,
      role: role === ROLE_STAFF ? ROLE_OWNER : role,
      name: dealership.ownerName || dealership.name,
      dealershipName: dealership.name,
      isStaff: false,
      isActive: dealership.isActive,
    };
    return user;
  }

  /** Xodim tokeni: xodim faol, PIN almashmagan, salon faol va obunasi bor bo'lishi kerak. */
  private async validateStaff(
    staffId: string,
    payload: TokenPayload & { iat?: number },
  ): Promise<AuthUser> {
    const staff = await this.prismaService.staff.findUnique({
      where: { id: staffId },
      select: staffAuthSelect,
    });

    if (
      !staff ||
      staff.dealershipId !== payload.dealership_id ||
      !staff.dealership.isActive
    ) {
      throw new UnauthorizedException({
        code: 'DEALERSHIP_NOT_FOUND',
        message: 'Foydalanuvchi topilmadi yoki faol emas',
      });
    }
    if (!staff.isActive) {
      throw new UnauthorizedException({
        code: 'STAFF_BLOCKED',
        message: 'Akkauntingiz bloklangan. Salon egasiga murojaat qiling',
      });
    }
    if (isTokenRevokedByPasswordChange(payload, staff.passwordChangedAt)) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'PIN oʻzgartirilgan. Iltimos, qayta tizimga kiring',
      });
    }

    // Salon bloklangan / obunasi tugagan bo'lsa xodim ham kira olmaydi.
    assertDealershipAccess(staff.dealership);

    return {
      id: staff.id,
      userId: staff.id,
      dealershipId: staff.dealershipId,
      dealership_id: staff.dealershipId,
      phone: staff.phone,
      role: ROLE_STAFF,
      name: staff.name,
      dealershipName: staff.dealership.name,
      isStaff: true,
      isActive: staff.isActive,
    };
  }
}
