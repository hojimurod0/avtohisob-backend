import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class GetSalesDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: 'all',
    enum: ['active', 'closed', 'cancelled', 'all'],
    description: 'Sotuv holati (active, closed, cancelled, all)',
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    example: 'Abror',
    description: 'Xaridor ismi, tel yoki mashina raqami boʻyicha qidiruv',
  })
  @IsOptional()
  @IsString()
  q?: string;
}
