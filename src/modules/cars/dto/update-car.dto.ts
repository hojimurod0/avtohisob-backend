import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateCarDto {
  @ApiPropertyOptional({ example: 'Kia K5 GT-Line' })
  @IsOptional()
  @IsString()
  model?: string;

  @ApiPropertyOptional({ example: 2023 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1980)
  @Max(new Date().getFullYear() + 1)
  year?: number;

  @ApiPropertyOptional({ example: '01 K 505 KK' })
  @IsOptional()
  @IsString()
  plate?: string;

  @ApiPropertyOptional({ example: 310000000 })
  @IsOptional()
  @Type(() => Number)
  price?: number;

  @ApiPropertyOptional({ example: 290000000 })
  @IsOptional()
  @Type(() => Number)
  purchase_price?: number;

  @ApiPropertyOptional({ example: 45000 })
  @IsOptional()
  @Type(() => Number)
  mileage?: number;

  @ApiPropertyOptional({ example: 'Oq' })
  @IsOptional()
  @IsString()
  color?: string;

  @ApiPropertyOptional({ example: 'XWB123...' })
  @IsOptional()
  @IsString()
  vin?: string;

  @ApiPropertyOptional({ example: '' })
  @IsOptional()
  @IsString()
  photo?: string;

  @ApiPropertyOptional({ example: 'Ideal holatda' })
  @IsOptional()
  @IsString()
  note?: string;
}
