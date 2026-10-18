import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../../common/dto/pagination.dto.js';
import { ClientCarDto } from '../../clients/dto/clients-response.dto.js';

export class PaymentItemDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'uuid' })
  sale_id!: string;

  @ApiProperty({ example: 'Abror Toshmatov' })
  buyer_name!: string;

  @ApiProperty({ example: '+998901234567' })
  buyer_phone!: string;

  @ApiProperty({ type: ClientCarDto })
  car!: ClientCarDto;

  @ApiProperty({ example: '2026-10-18' })
  date!: string;

  @ApiProperty({ example: 3500000 })
  amount!: number;

  @ApiProperty({ example: 'installment', enum: ['down', 'installment', 'cash'] })
  kind!: string;

  @ApiProperty({ example: 'cash', enum: ['cash', 'card', 'transfer'] })
  method!: string;

  @ApiProperty({ example: 'KV-10023' })
  receipt_number!: string;

  @ApiProperty({ example: '2026-10-18T14:30:00.000Z' })
  created_at!: Date;
}

export class PaginatedPaymentsResponseDto {
  @ApiProperty({ type: [PaymentItemDto], description: 'Toʻlovlar roʻyxati' })
  data!: PaymentItemDto[];

  @ApiProperty({ type: PaginationMetaDto, description: 'Sahifalash maʼlumotlari' })
  meta!: PaginationMetaDto;
}
