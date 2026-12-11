import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, registerDecorator, type ValidationOptions } from 'class-validator';
import { IsCalendarDate } from '../../../common/decorators/calendar-date.decorator.js';

/** `from` ≤ `to` (ikkalasi berilganda; `YYYY-MM-DD` satrlari leksik solishtiriladi). */
function NotAfter(other: string, options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'notAfter',
      target: object.constructor,
      propertyName,
      constraints: [other],
      options: {
        message: `${propertyName} ${other} dan keyin boʻlmasligi kerak`,
        ...options,
      },
      validator: {
        validate(value: unknown, args) {
          const end = (args?.object as Record<string, unknown> | undefined)?.[other];
          if (typeof value !== 'string' || !value) return true;
          if (typeof end !== 'string' || !end) return true;
          return value <= end;
        },
      },
    });
}

/**
 * `GET /reports/profit?from=YYYY-MM-DD&to=YYYY-MM-DD` — ikkalasi ham ixtiyoriy (berilmasa — chegara yo'q,
 * ikkalasi ham berilmasa — butun davr). Chegaralar kiradi (`from ≤ sale_date ≤ to`).
 */
export class ProfitQueryDto {
  @ApiPropertyOptional({
    example: '2026-12-01',
    description: 'Davr boshi (YYYY-MM-DD, kiradi). Berilmasa — boshidan',
  })
  @IsOptional()
  @IsCalendarDate({ allowEmpty: true })
  @NotAfter('to', { message: 'from to dan keyin boʻlmasligi kerak' })
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-31',
    description: 'Davr oxiri (YYYY-MM-DD, kiradi). Berilmasa — shu kungacha cheklanmagan',
  })
  @IsOptional()
  @IsCalendarDate({ allowEmpty: true })
  to?: string;
}
