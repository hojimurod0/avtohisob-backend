import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard } from '@nestjs/throttler';

const jwt = new JwtService();

/**
 * Joriy so'rovning haqiqiy IP manzili. `trust proxy` (main.ts, TRUST_PROXY) yoqilgani uchun Express
 * `req.ip` ni X-Forwarded-For dan faqat ishonchli proksilar soni bo'yicha oladi — mijoz o'zi yozgan
 * soxta X-Forwarded-For boshi hisobga olinmaydi.
 */
export function clientIp(req: Record<string, any>): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    // 1. Agar foydalanuvchi allaqachon aniqlangan bo'lsa — diler ID bo'yicha
    if (req.user?.dealershipId || req.user?.id) {
      return `user:${req.user.dealershipId || req.user.id}`;
    }

    // 2. Bu guard JWT guard dan oldin ishlaydi: tokenni o'zimiz tekshiramiz.
    //    Faqat imzosi to'g'ri token diler chelagiga tushadi; soxta yoki eskirgan token — IP bo'yicha.
    //    (Avval tokenning birinchi belgilari olinardi — bu JWT sarlavhasi, hamma tokenda bir xil edi.)
    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const secret = process.env.JWT_ACCESS_TOKEN_SECRET_KEY?.trim();
      if (secret) {
        try {
          const payload = jwt.verify<{ sub?: string }>(authHeader.slice(7), {
            secret,
          });
          if (payload?.sub) return `user:${payload.sub}`;
        } catch {
          /* yaroqsiz token — pastda IP bo'yicha */
        }
      }
    }

    // 3. Tizimga kirmagan yoki yaroqsiz tokenli so'rovlar — IP bo'yicha
    return `ip:${clientIp(req)}`;
  }
}
