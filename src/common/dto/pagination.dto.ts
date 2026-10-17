import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

export class PaginationQueryDto {
  @ApiPropertyOptional({
    example: 1,
    description: 'Sahifa raqami (1 dan boshlanadi)',
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page butun son boʻlishi kerak' })
  @Min(1, { message: 'page kamida 1 boʻlishi kerak' })
  page?: number = 1;

  @ApiPropertyOptional({
    example: 20,
    description: 'Bir sahifadagi elementlar soni',
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit butun son boʻlishi kerak' })
  @Min(1, { message: 'limit kamida 1 boʻlishi kerak' })
  limit?: number = 20;
}
