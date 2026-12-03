import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../common/decorators/calendar-date.decorator.js';
import { IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class GetPaymentsDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: '2026-10-01',
    description: 'Boshlanish sanasi (YYYY-MM-DD)',
  })
  @IsOptional()
  @IsString()
  @IsCalendarDate({ allowEmpty: true })
  from?: string;

  @ApiPropertyOptional({
    example: '2026-10-31',
    description: 'Tugash sanasi (YYYY-MM-DD)',
  })
  @IsOptional()
  @IsString()
  @IsCalendarDate({ allowEmpty: true })
  to?: string;
}
