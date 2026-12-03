import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import {
  MAX_SEARCH_LENGTH,
  PaginationQueryDto,
} from '../../../common/dto/pagination.dto.js';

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
  @MaxLength(MAX_SEARCH_LENGTH, {
    message: `Qidiruv matni koʻpi bilan ${MAX_SEARCH_LENGTH} belgi boʻlishi kerak`,
  })
  q?: string;

  @ApiPropertyOptional({
    example: 'true',
    description:
      'Avvalgi (legacy) mashinalar boʻyicha filter: true (faqat avvalgilar), false (faqat oddiylar), berilmasa hammasi',
    required: false,
  })
  @IsOptional()
  legacy?: string | boolean;
}
