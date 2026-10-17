import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  CarCondition,
  DriveType,
  FuelType,
  Transmission,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class FilterCarListingDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Marka ID si' })
  @IsOptional()
  @IsString()
  brandId?: string;

  @ApiPropertyOptional({ description: 'Model ID si' })
  @IsOptional()
  @IsString()
  modelId?: string;

  @ApiPropertyOptional({ description: 'Minimal narx' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({ description: 'Maksimal narx' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({ description: 'Minimal yil' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  minYear?: number;

  @ApiPropertyOptional({ description: 'Maksimal yil' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  maxYear?: number;

  @ApiPropertyOptional({ enum: FuelType, description: 'Yoqilgʻi turi' })
  @IsOptional()
  @IsEnum(FuelType)
  fuelType?: FuelType;

  @ApiPropertyOptional({ enum: Transmission, description: 'Uzatmalar qutisi' })
  @IsOptional()
  @IsEnum(Transmission)
  transmission?: Transmission;

  @ApiPropertyOptional({ enum: DriveType, description: 'Privod' })
  @IsOptional()
  @IsEnum(DriveType)
  driveType?: DriveType;

  @ApiPropertyOptional({ enum: CarCondition, description: 'Holati' })
  @IsOptional()
  @IsEnum(CarCondition)
  condition?: CarCondition;

  @ApiPropertyOptional({ description: 'Shahar' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ description: 'Diler ID si' })
  @IsOptional()
  @IsString()
  dealerId?: string;

  @ApiPropertyOptional({ description: 'Qidiruv soʻzi (sarlavha yoki tavsif)' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description:
      'Saralash: newest (standart), price_asc, price_desc, mileage_asc',
    default: 'newest',
  })
  @IsOptional()
  @IsString()
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'mileage_asc';
}
