import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../../common/dto/pagination.dto.js';

export class SaleCarShortDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Chevrolet Cobalt' })
  model!: string;

  @ApiProperty({ example: 2023 })
  year!: number;

  @ApiProperty({ example: '01A777AA' })
  plate!: string;

  @ApiProperty({ example: 'Oq', description: 'Rangi (eski mashinalarda "")' })
  color!: string;

  @ApiProperty({
    example: 120000,
    nullable: true,
    type: Number,
    description: 'Probeg, km (kiritilmagan boʻlsa null)',
  })
  mileage!: number | null;
}

export class SaleSummaryItemDto {
  @ApiProperty({ example: 140000000 })
  total!: number;

  @ApiProperty({ example: 45000000 })
  paid!: number;

  @ApiProperty({ example: 95000000 })
  remaining!: number;

  @ApiProperty({ example: false })
  is_overdue!: boolean;

  @ApiProperty({ example: 0 })
  overdue_amount!: number;

  @ApiProperty({ example: 0 })
  overdue_days!: number;

  @ApiProperty({
    example: 0,
    description:
      'Boshlangʻich toʻlovdan hali olinmagan qism ("qisman"). Qoldiqqa kiradi, kechikkanga kirmaydi.',
  })
  down_payment_left!: number;
}

export class SaleItemDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'uuid' })
  car_id!: string;

  @ApiProperty({ type: SaleCarShortDto })
  car!: SaleCarShortDto;

  @ApiProperty({ example: 'Abror Toshmatov' })
  buyer_name!: string;

  @ApiProperty({ example: '+998901234567' })
  buyer_phone!: string;

  @ApiProperty({ example: 'AD1234567' })
  passport_number!: string;

  @ApiProperty({ example: '50208037340059' })
  passport_pinfl!: string;

  @ApiProperty({ example: '/sales/uuid/passport-photo' })
  passport_photo!: string;

  @ApiProperty({ example: '/sales/uuid/passport-photo-back' })
  passport_photo_back!: string;

  @ApiProperty({
    example: 'Akmal Zokirov',
    description: 'Sotuv paytidagi mashina egasi (sotuvchi)',
  })
  prev_owner_name!: string;

  @ApiProperty({ example: '+998901234567' })
  prev_owner_phone!: string;

  @ApiProperty({ example: 'AB1234567' })
  prev_owner_passport!: string;

  @ApiProperty({ example: '31234567890123' })
  prev_owner_pinfl!: string;

  @ApiProperty({ example: 'plan', enum: ['cash', 'plan'] })
  type!: string;

  @ApiProperty({ example: '2026-10-15' })
  sale_date!: string;

  @ApiProperty({ example: 140000000 })
  price!: number;

  @ApiProperty({ example: 35000000 })
  down_payment!: number;

  @ApiPropertyOptional({ example: 35000000, nullable: true })
  actual_down_payment?: number | null;

  @ApiProperty({ example: 24 })
  months!: number;

  @ApiPropertyOptional({ example: '2026-11-15', nullable: true })
  first_due_date?: string | null;

  @ApiProperty({ example: 4375000 })
  monthly_payment!: number;

  @ApiProperty({ example: 4375000 })
  last_payment!: number;

  @ApiProperty({ example: 105000000 })
  financed!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiPropertyOptional({ example: '' })
  note?: string;

  @ApiProperty({ example: 'active', enum: ['active', 'closed', 'cancelled'] })
  status!: string;

  @ApiProperty({ example: '2026-10-15T12:00:00.000Z' })
  created_at!: Date;

  @ApiProperty({ type: SaleSummaryItemDto })
  summary!: SaleSummaryItemDto;
}

export class PaginatedSalesResponseDto {
  @ApiProperty({ type: [SaleItemDto], description: 'Sotuvlar roʻyxati' })
  data!: SaleItemDto[];

  @ApiProperty({
    type: PaginationMetaDto,
    description: 'Sahifalash maʼlumotlari',
  })
  meta!: PaginationMetaDto;
}
