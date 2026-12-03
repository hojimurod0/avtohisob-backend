import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import {
  MAX_SEARCH_LENGTH,
  PaginationQueryDto,
} from '../../../common/dto/pagination.dto.js';

export class GetCarsDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: 'all',
    enum: ['stock', 'sold', 'all'],
    description: 'Mashina holati (stock, sold, all)',
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    example: 'Cobalt',
    description: 'Model, yil yoki davlat raqami boʻyicha qidiruv',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_SEARCH_LENGTH, {
    message: `Qidiruv matni koʻpi bilan ${MAX_SEARCH_LENGTH} belgi boʻlishi kerak`,
  })
  q?: string;
}
