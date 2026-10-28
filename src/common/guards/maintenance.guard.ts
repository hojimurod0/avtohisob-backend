import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';

/**
 * Xizmat / sinov endpointlari (ma'lumot ko'chirish, test tozalash, sinov push).
 * Production'da yopiq — 404 qaytaradi. Kerak bo'lganda vaqtincha `ENABLE_MAINTENANCE_ENDPOINTS=true`
 * qilib ochiladi va ishdan keyin yana o'chiriladi.
 */
@Injectable()
export class MaintenanceGuard implements CanActivate {
  canActivate(): boolean {
    const isProd = (process.env.NODE_ENV || '').trim() === 'production';
    const enabled =
      (process.env.ENABLE_MAINTENANCE_ENDPOINTS || '').trim() === 'true';
    if (isProd && !enabled) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }
    return true;
  }
}
