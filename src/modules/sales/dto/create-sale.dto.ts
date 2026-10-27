import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ScheduleRowDto {
  @ApiProperty({
    example: '2023-02-15',
    description: 'Toʻlov sanasi (YYYY-MM-DD)',
  })
  @IsNotEmpty({ message: 'To‘lov sanasi kiritilishi shart' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Sana formati YYYY-MM-DD bo‘lishi kerak',
  })
  due_date!: string;

  @ApiProperty({ example: 8000, description: 'Oylik toʻlov summasi' })
  @IsNotEmpty({ message: 'Summa kiritilishi shart' })
  @Type(() => Number)
  @IsInt({ message: 'Summa butun son bo‘lishi kerak' })
  @Min(1, { message: 'Summa musbat bo‘lishi kerak' })
  amount!: number;

  @ApiPropertyOptional({
    example: true,
    description: 'Allaqachon toʻlanganmi (legacy uchun)',
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  paid?: boolean;
}

export class CreateSaleDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'Mashina ID si',
  })
  @IsNotEmpty({ message: 'Mashina tanlanishi shart' })
  @IsString()
  car_id!: string;

  @ApiProperty({ example: 'Ali Valiyev', description: 'Xaridor ismi' })
  @IsNotEmpty({ message: 'Xaridor ismi kiritilishi shart' })
  @IsString()
  @Length(2, 80, {
    message: 'Xaridor ismi 2 dan 80 gacha belgidan iborat boʻlishi kerak',
  })
  buyer_name!: string;

  @ApiProperty({
    example: '+998901234567',
    description: 'Telefon raqam',
    required: false,
  })
  @IsOptional()
  @IsString()
  @Matches(/^(\+998\d{9})?$/, {
    message:
      'Telefon raqami +998 bilan boshlanishi va 9 ta raqamdan iborat boʻlishi kerak',
  })
  buyer_phone?: string;

  @ApiProperty({
    example: 'plan',
    enum: ['cash', 'plan'],
    description: 'Toʻlov turi: cash yoki plan',
  })
  @IsNotEmpty({ message: 'Toʻlov turi kiritilishi shart' })
  @IsString()
  type!: 'cash' | 'plan';

  @ApiProperty({
    example: '2026-10-17',
    description: 'Sotuv sanasi (YYYY-MM-DD)',
  })
  @IsNotEmpty({ message: 'Sotuv sanasi kiritilishi shart' })
  @IsString()
  sale_date!: string;

  @ApiProperty({ example: 15000, description: 'Mashina narxi ($)' })
  @IsNotEmpty({ message: 'Narx kiritilishi shart' })
  @Type(() => Number)
  @IsNumber()
  @Min(1, { message: 'Narx 0 dan katta boʻlishi kerak' })
  price!: number;

  @ApiProperty({
    example: 3000,
    description: 'Boshlangʻich toʻlov ($)',
    required: false,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  down_payment?: number;

  @ApiProperty({
    example: null,
    description: 'Amalda berilgan boshlangʻich toʻlov',
    required: false,
  })
  @IsOptional()
  @Type(() => Number)
  actual_down_payment?: number | null;

  @ApiProperty({
    example: 2,
    description: 'Nasiya muddati (oylar soni: 1-120)',
    required: false,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  months?: number;

  @ApiProperty({
    example: '2026-11-17',
    description: 'Birinchi toʻlov sanasi',
    required: false,
  })
  @IsOptional()
  @IsString()
  first_due_date?: string;

  @ApiProperty({ example: '', description: 'Qaydlar', required: false })
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({
    example: 'AD1234567',
    description: 'Pasport / ID-karta raqami (2 ta harf, 7 ta raqam)',
    required: false,
  })
  @IsOptional()
  @IsString()
  passport_number?: string;

  @ApiPropertyOptional({
    example: '50208037340059',
    description: 'JShShIR (14 ta raqam)',
    required: false,
  })
  @IsOptional()
  @IsString()
  passport_pinfl?: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Avvalgi (2023-yildan oldin sotilgan) mashina belgisi',
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  is_legacy?: boolean;

  @ApiPropertyOptional({
    type: [ScheduleRowDto],
    description: 'Qoʻlda kiritilgan oylik toʻlovlar jadvali (ixtiyoriy)',
    required: false,
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScheduleRowDto)
  schedule?: ScheduleRowDto[];
}
