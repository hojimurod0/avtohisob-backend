import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsMoney } from '../../../common/decorators/money.decorator.js';
import { IsCarColor, IsCarMileage } from './car-details.decorators.js';

export class UpdateCarDto {
  @ApiPropertyOptional({ example: 'Kia K5 GT-Line' })
  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'Model nomi 80 belgidan oshmasligi kerak' })
  model?: string;

  @ApiPropertyOptional({ example: 2023 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1950)
  @Max(new Date().getFullYear() + 1)
  year?: number;

  @ApiPropertyOptional({ example: '01 K 505 KK' })
  @IsOptional()
  @IsString()
  @MaxLength(16, { message: 'Davlat raqami 16 belgidan oshmasligi kerak' })
  plate?: string;

  @ApiPropertyOptional({ example: 310000000 })
  @IsOptional()
  @IsMoney()
  price?: number;

  @ApiPropertyOptional({
    example: 'Azizbek',
    description: 'Kimdan olingan (ism)',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'Sotuvchi ismi 80 belgidan oshmasligi kerak' })
  seller_name?: string;

  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Sotuvchi telefoni',
    required: false,
  })
  @IsOptional()
  @IsString()
  @Matches(/^(\+998\d{9})?$/, {
    message:
      'Telefon raqami noto‘g‘ri (+998XXXXXXXXX formatida bo‘lishi kerak)',
  })
  seller_phone?: string;

  @ApiPropertyOptional({
    example: 'AD1234567',
    description: 'Sotuvchi pasport / ID-karta raqami (2 ta harf, 7 ta raqam)',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(16, { message: 'Pasport raqami 16 belgidan oshmasligi kerak' })
  seller_passport?: string;

  @ApiPropertyOptional({
    example: '50208037340059',
    description: 'Sotuvchi JShShIR (14 ta raqam)',
    required: false,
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
