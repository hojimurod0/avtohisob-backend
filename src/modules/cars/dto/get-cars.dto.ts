import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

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
  q?: string;
}
