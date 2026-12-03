import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import {
  isStaffUser,
  stripForStaff,
} from '../helpers/staff-access.helper.js';

/**
 * Xodim (staff) tokeni bilan kelgan so'rov javobidan salon bo'yicha UMUMIY foyda/xarajat kalitlari
 * olib tashlanadi (v3, S-4: individual tannarx/xarajat/foyda xodimga ko'rinadi; egasiga javob o'zgarmaydi).
 */
@Injectable()
export class StaffResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const user = context.switchToHttp().getRequest()?.user;
    if (!isStaffUser(user)) return next.handle();
    return next.handle().pipe(map((data) => stripForStaff(data)));
  }
}
