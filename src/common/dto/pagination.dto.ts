import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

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
    description:
      'Bir sahifadagi elementlar soni (1 dan 100 gacha, odatiy: 50, ilova: 100)',
    default: 50,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit butun son boʻlishi kerak' })
  @Min(1, { message: 'limit kamida 1 boʻlishi kerak' })
  @Max(100, { message: 'limit koʻpi bilan 100 boʻlishi kerak' })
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
