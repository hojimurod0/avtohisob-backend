import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    // 1. Agar foydalanuvchi tizimga kirgan bo'lsa (JWT token orqali), diler ID bo'yicha hisoblash
    if (req.user?.dealershipId || req.user?.id) {
      return `user:${req.user.dealershipId || req.user.id}`;
    }

    // 2. Agar Authorization Bearer token headerda bo'lsa, token bo'yicha hisoblash
    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return `token:${authHeader.substring(7, 39)}`;
    }

    // 3. Tizimga kirmagan so'rovlar uchun IP bo'yicha hisoblash (Wi-Fi proxy / forwarding hisobga olingan)
    const ip = req.ips?.length
      ? req.ips[0]
      : req.ip || req.socket?.remoteAddress || 'unknown';

    return `ip:${ip}`;
  }
}
