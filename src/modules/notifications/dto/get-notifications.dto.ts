import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class GetNotificationsDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: "Guruhlash turi (masalan: 'payments')",
    example: 'payments',
    required: false,
  })
  @IsOptional()
  @IsString()
  group?: string;
}
