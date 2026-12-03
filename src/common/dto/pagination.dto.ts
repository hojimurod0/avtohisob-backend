import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** Barcha sahifalangan ro'yxatlarda `limit` ning yuqori chegarasi (parsePagination ham shuni ishlatadi). */
export const MAX_PAGE_LIMIT = 500;

/** Qidiruv matnining eng uzun qiymati (juda uzun `q` bilan bazani band qilib bo'lmasin). */
export const MAX_SEARCH_LENGTH = 100;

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
    example: 50,
    description: 'Bir sahifadagi elementlar soni (1 dan 500 gacha, odatiy: 50)',
    default: 50,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit butun son boʻlishi kerak' })
  @Min(1, { message: 'limit kamida 1 boʻlishi kerak' })
  @Max(MAX_PAGE_LIMIT, {
    message: `limit koʻpi bilan ${MAX_PAGE_LIMIT} boʻlishi kerak`,
  })
  limit?: number = 50;
}

export class PaginationMetaDto {
  @ApiProperty({ example: 1, description: 'Joriy sahifa raqami' })
  page!: number;

  @ApiProperty({ example: 50, description: 'Har bir sahifadagi limit' })
  limit!: number;

  @ApiProperty({ example: 150, description: 'Jami elementlar soni' })
  total!: number;

  @ApiProperty({ example: 3, description: 'Jami sahifalar soni' })
  total_pages!: number;
}
