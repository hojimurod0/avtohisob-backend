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
  @Min(1950)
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
}
