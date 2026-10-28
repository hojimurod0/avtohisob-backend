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

export class UpdateCarDto {
  @ApiPropertyOptional({ example: 'Kia K5 GT-Line' })
  @IsOptional()
  @IsString()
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
}
