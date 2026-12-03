import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import {
  IsCalendarDate,
  IsCalendarMonth,
} from '../../../common/decorators/calendar-date.decorator.js';

/** `?date=YYYY-MM-DD` (berilmasa — bugun, Toshkent vaqti). */
export class ReportDateQueryDto {
  @ApiPropertyOptional({
    example: '2026-11-30',
    description: 'Sana (YYYY-MM-DD)',
  })
  @IsOptional()
  @IsCalendarDate({ allowEmpty: true })
  date?: string;
}

/** `?month=YYYY-MM&mode=plan|left`. */
export class ReportMonthQueryDto {
  @ApiPropertyOptional({ example: '2026-11', description: 'Oy (YYYY-MM)' })
  @IsOptional()
  @IsCalendarMonth()
  month?: string;

  @ApiPropertyOptional({
    enum: ['plan', 'left'],
    description: 'plan (barchasi) yoki left (faqat qolganlar)',
  })
  @IsOptional()
  @IsIn(['plan', 'left'], { message: 'mode plan yoki left boʻlishi kerak' })
  mode?: 'plan' | 'left';
}
