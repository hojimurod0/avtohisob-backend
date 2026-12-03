import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../../common/dto/pagination.dto.js';

export class CarActiveSaleSimpleDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Abror Toshmatov' })
  buyer_name!: string;

  @ApiProperty({ example: '+998901234567' })
  buyer_phone!: string;

  @ApiProperty({ example: 'plan' })
  type!: string;

  @ApiProperty({ example: 140000000 })
  price!: number;

  @ApiProperty({ example: '2026-10-15' })
  sale_date!: string;
}

export class CarItemDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Chevrolet Cobalt' })
  model!: string;

  @ApiProperty({ example: 2023 })
  year!: number;

  @ApiProperty({ example: '01A777AA' })
  plate!: string;

  @ApiProperty({ example: 'stock', enum: ['stock', 'sold'] })
  status!: string;

  @ApiProperty({ example: 125000000 })
  price!: number;

  @ApiProperty({ example: 'Oq', description: 'Rangi (eski mashinalarda "")' })
  color!: string;

  @ApiProperty({
    example: 120000,
    nullable: true,
    type: Number,
    description: 'Probeg, km (kiritilmagan boʻlsa null)',
  })
  mileage!: number | null;

  @ApiProperty({ example: '2026-10-01T12:00:00.000Z' })
  created_at!: Date;

  @ApiProperty({ example: '2026-10-01T12:00:00.000Z' })
  updated_at!: Date;

  @ApiProperty({ example: 17, description: 'Avtosalonda turgan kunlar soni' })
  days_in_stock!: number;

  @ApiPropertyOptional({ type: CarActiveSaleSimpleDto, nullable: true })
  sale?: CarActiveSaleSimpleDto | null;
}

export class PaginatedCarsResponseDto {
  @ApiProperty({ type: [CarItemDto], description: 'Mashinalar roʻyxati' })
  data!: CarItemDto[];

  @ApiProperty({ type: PaginationMetaDto, description: 'Sahifalash maʼlumotlari' })
  meta!: PaginationMetaDto;
}
