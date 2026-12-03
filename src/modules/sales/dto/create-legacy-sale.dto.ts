import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../common/decorators/calendar-date.decorator.js';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsMoney } from '../../../common/decorators/money.decorator.js';
import {
  IsCarColor,
  IsCarMileage,
} from '../../cars/dto/car-details.decorators.js';

const PHONE_RE = /^(\+998\d{9})?$/;
const PHONE_MESSAGE =
  'Telefon raqami noto‘g‘ri (+998XXXXXXXXX formatida bo‘lishi kerak)';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'Sana formati YYYY-MM-DD bo‘lishi kerak';

export class LegacyCarDto {
  @ApiProperty({ example: 'Cobalt', description: 'Model nomi' })
  @IsNotEmpty({ message: 'Model nomi kiritilishi shart' })
  @IsString()
  @MaxLength(80, { message: 'Model nomi 80 belgidan oshmasin' })
  model!: string;

  @ApiProperty({ example: 2020, description: 'Yili' })
  @IsNotEmpty({ message: 'Yili kiritilishi shart' })
  @Type(() => Number)
  @IsInt()
  @Min(1950)
  year!: number;

  @ApiProperty({ example: '01A123BC', description: 'Davlat raqami' })
  @IsNotEmpty({ message: 'Davlat raqami kiritilishi shart' })
  @IsString()
  @MaxLength(16, { message: 'Davlat raqami 16 belgidan oshmasin' })
  plate!: string;

  @ApiProperty({ example: 15000, description: 'Mashina narxi ($)' })
  @IsNotEmpty()
  @IsMoney(1)
  price!: number;

  @ApiPropertyOptional({ example: 'Azizbek', description: 'Sotuvchi ismi' })
  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'Ism 80 belgidan oshmasin' })
  seller_name?: string;

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Sotuvchi telefoni',
  })
  @IsOptional()
  @IsString()
  @Matches(PHONE_RE, { message: PHONE_MESSAGE })
  seller_phone?: string;

  @ApiPropertyOptional({
    example: 'AB1234567',
    description: 'Sotuvchi pasport / ID-karta raqami',
  })
  @IsOptional()
  @IsString()
  @MaxLength(16, { message: 'Pasport raqami 16 belgidan oshmasligi kerak' })
  seller_passport?: string;

  @ApiPropertyOptional({
    example: '31234567890123',
    description: 'Sotuvchi JShShIR',
  })
  @IsOptional()
  @IsString()
  @MaxLength(14, { message: 'JShShIR 14 belgidan oshmasligi kerak' })
  seller_pinfl?: string;

  @IsCarColor()
  color?: string;

  @IsCarMileage()
  mileage?: number | null;
}

export class LegacySaleDetailsDto {
  @ApiProperty({ example: 'Azizbek Karimov', description: 'Xaridor ismi' })
  @IsNotEmpty({ message: 'Xaridor ismi kiritilishi shart' })
  @IsString()
  @MaxLength(80, { message: 'Xaridor ismi 80 belgidan oshmasin' })
  buyer_name!: string;

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Xaridor telefoni',
  })
  @IsOptional()
  @IsString()
  @Matches(PHONE_RE, { message: PHONE_MESSAGE })
  buyer_phone?: string;

  @ApiProperty({
    example: '2023-01-15',
    description: 'Sotuv sanasi (YYYY-MM-DD)',
  })
  @IsNotEmpty({ message: 'Sotuv sanasi kiritilishi shart' })
  @IsString()
  @Matches(DATE_RE, { message: DATE_MESSAGE })
  @IsCalendarDate()
  sale_date!: string;

  @ApiProperty({ example: 15000, description: 'Sotish narxi ($)' })
  @IsNotEmpty()
  @IsMoney(1)
  price!: number;

  @ApiProperty({ example: 3000, description: 'Boshlangʻich toʻlov ($)' })
  @IsNotEmpty()
  @IsMoney()
  down_payment!: number;

  @ApiPropertyOptional({ example: 6, description: 'Oylar soni' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(120, { message: 'Nasiya muddati 120 oydan oshmasin' })
  months?: number;

  @ApiPropertyOptional({
    example: '2023-02-15',
    description: 'Birinchi toʻlov sanasi',
  })
  @IsOptional()
  @IsString()
  @Matches(DATE_RE, { message: DATE_MESSAGE })
  @IsCalendarDate({ allowEmpty: true })
  first_due_date?: string;

  @ApiPropertyOptional({ example: '', description: 'Izoh' })
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({ example: 'AD1234567', description: 'Pasport raqami' })
  @IsOptional()
  @IsString()
  passport_number?: string;

  @ApiPropertyOptional({ example: '50208037340059', description: 'JShShIR' })
  @IsOptional()
  @IsString()
  passport_pinfl?: string;
}

/**
 * Daftardan ko'chiriladigan oy: summa ixtiyoriy — bo'sh qoldirilgan oylar qoldiqdan teng taqsimlanadi.
 */
export class LegacyScheduleRowDto {
  @ApiProperty({ example: '2023-02-15', description: 'Toʻlov sanasi' })
  @IsNotEmpty({ message: 'To‘lov sanasi kiritilishi shart' })
  @IsString()
  @Matches(DATE_RE, { message: DATE_MESSAGE })
  @IsCalendarDate()
  due_date!: string;

  @ApiPropertyOptional({
    example: 2000,
    description: 'Oylik summa ($). Boʻsh yoki 0 — avtomatik hisoblanadi',
  })
  @IsOptional()
  @IsMoney()
  amount?: number;

  @ApiPropertyOptional({ example: true, description: 'Allaqachon toʻlanganmi' })
  @IsOptional()
  @IsBoolean()
  paid?: boolean;
}

export class CreateLegacySaleDto {
  @ApiProperty({ type: LegacyCarDto, description: 'Mashina maʼlumotlari' })
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => LegacyCarDto)
  car!: LegacyCarDto;

  @ApiProperty({
    type: LegacySaleDetailsDto,
    description: 'Sotuv maʼlumotlari',
  })
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => LegacySaleDetailsDto)
  sale!: LegacySaleDetailsDto;

  @ApiPropertyOptional({
    type: [LegacyScheduleRowDto],
    description:
      'Toʻlovlar rejasi. Yigʻindi qoldiqqa teng boʻlishi shart emas (daftardagi haqiqiy summalar)',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LegacyScheduleRowDto)
  schedule?: LegacyScheduleRowDto[];
}
