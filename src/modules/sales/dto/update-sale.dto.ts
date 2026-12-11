import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsCalendarDate } from '../../../common/decorators/calendar-date.decorator.js';
import { IsMoney } from '../../../common/decorators/money.decorator.js';
import { ScheduleRowDto } from './create-sale.dto.js';

/**
 * PATCH /sales/:id — shartnomadagi xatoni tuzatish (faqat egasi).
 * Yuborilmagan maydon o'zgarmaydi. Oylik to'lovlar saqlanadi, jadval va holat qayta hisoblanadi.
 * Pasport raqami va JShShIR alohida: `PUT /sales/:id/passport`.
 */
export class UpdateSaleDto {
  @ApiPropertyOptional({ example: 'Ali Valiyev', description: 'Xaridor ismi' })
  @IsOptional()
  @IsString()
  @Length(2, 80, {
    message: 'Xaridor ismi 2 dan 80 gacha belgidan iborat boʻlishi kerak',
  })
  buyer_name?: string;

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Telefon raqam (bo‘sh satr — o‘chirish)',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(\+998\d{9})?$/, {
    message:
      'Telefon raqami +998 bilan boshlanishi va 9 ta raqamdan iborat boʻlishi kerak',
  })
  buyer_phone?: string;

  @ApiPropertyOptional({ example: 15000, description: 'Sotuv narxi ($)' })
  @IsOptional()
  @IsMoney(1)
  price?: number;

  @ApiPropertyOptional({
    example: 3000,
    description: 'Kelishilgan boshlangʻich toʻlov ($)',
  })
  @IsOptional()
  @IsMoney()
  down_payment?: number;

  @ApiPropertyOptional({
    example: 2000,
    nullable: true,
    description:
      'Amalda olingan boshlangʻich toʻlov ($); null — kelishilgani toʻliq olingan',
  })
  @IsOptional()
  @IsMoney()
  actual_down_payment?: number | null;

  @ApiPropertyOptional({ example: 12, description: 'Nasiya muddati (1–120 oy)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Muddat butun son boʻlishi kerak' })
  @Min(1, { message: 'Nasiya muddati 1 dan 120 oygacha boʻlishi kerak' })
  @Max(120, { message: 'Nasiya muddati 1 dan 120 oygacha boʻlishi kerak' })
  months?: number;

  @ApiPropertyOptional({
    example: '2026-11-17',
    description:
      'Birinchi toʻlov sanasi (YYYY-MM-DD). Toʻlov kuni shu sanadan aniqlanadi.',
  })
  @IsOptional()
  @IsString()
  @IsCalendarDate()
  first_due_date?: string;

  @ApiPropertyOptional({
    type: [ScheduleRowDto],
    description:
      'Qoʻlda kiritilgan jadval: berilsa almashtiriladi, boʻsh roʻyxat — oylar teng boʻlinadi',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScheduleRowDto)
  schedule?: ScheduleRowDto[];
}
