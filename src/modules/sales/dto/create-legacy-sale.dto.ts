import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ScheduleRowDto } from './create-sale.dto.js';

export class LegacyCarDto {
  @ApiProperty({ example: 'Cobalt', description: 'Model nomi' })
  @IsNotEmpty({ message: 'Model nomi kiritilishi shart' })
  @IsString()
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
  plate!: string;

  @ApiProperty({ example: 15000, description: 'Mashina narxi ($)' })
  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  price!: number;

  @ApiPropertyOptional({ example: 'Azizbek', description: 'Sotuvchi ismi' })
  @IsOptional()
  @IsString()
  seller_name?: string;

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Sotuvchi telefoni',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(\+998\d{9})?$/, {
    message:
      'Telefon raqami noto‘g‘ri (+998XXXXXXXXX formatida bo‘lishi kerak)',
  })
  seller_phone?: string;
}

export class LegacySaleDetailsDto {
  @ApiProperty({ example: 'Azizbek Karimov', description: 'Xaridor ismi' })
  @IsNotEmpty({ message: 'Xaridor ismi kiritilishi shart' })
  @IsString()
  buyer_name!: string;

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Xaridor telefoni',
  })
  @IsOptional()
  @IsString()
  buyer_phone?: string;

  @ApiProperty({
    example: '2023-01-15',
    description: 'Sotuv sanasi (YYYY-MM-DD)',
  })
  @IsNotEmpty({ message: 'Sotuv sanasi kiritilishi shart' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  sale_date!: string;

  @ApiProperty({ example: 15000, description: 'Sotish narxi ($)' })
  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  price!: number;

  @ApiProperty({ example: 3000, description: 'Boshlangʻich toʻlov ($)' })
  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  down_payment!: number;

  @ApiPropertyOptional({ example: 6, description: 'Oylar soni' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  months?: number;

  @ApiPropertyOptional({
    example: '2023-02-15',
    description: 'Birinchi toʻlov sanasi',
  })
  @IsOptional()
  @IsString()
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
    type: [ScheduleRowDto],
    description: 'Toʻlovlar rejasi',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScheduleRowDto)
  schedule?: ScheduleRowDto[];
}
