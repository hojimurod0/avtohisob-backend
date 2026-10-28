import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';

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
