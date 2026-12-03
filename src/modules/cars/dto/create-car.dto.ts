import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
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

export class CreateCarDto {
  @ApiProperty({ example: 'Kia K5 GT-Line', description: 'Mashina modeli' })
  @IsNotEmpty({ message: 'Model nomi kiritilishi shart' })
  @IsString()
  @MaxLength(80, { message: 'Model nomi 80 belgidan oshmasligi kerak' })
  model!: string;

  @ApiProperty({ example: 2023, description: 'Ishlab chiqarilgan yili' })
  @IsNotEmpty({ message: 'Yili kiritilishi shart' })
  @Type(() => Number)
  @IsInt({ message: 'Yil butun son boʻlishi kerak' })
  @Min(1950, { message: 'Yil 1950 dan kichik boʻlmasligi kerak' })
  @Max(new Date().getFullYear() + 1, {
    message: 'Kelgusi yildan katta boʻlmasligi kerak',
  })
  year!: number;

  @ApiProperty({ example: '01 K 505 KK', description: 'Davlat raqami' })
  @IsNotEmpty({ message: 'Davlat raqami kiritilishi shart' })
  @IsString()
  @MaxLength(16, { message: 'Davlat raqami 16 belgidan oshmasligi kerak' })
  plate!: string;

  @ApiPropertyOptional({
    example: 15000,
    description: 'Sotish narxi ($)',
    required: false,
  })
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
