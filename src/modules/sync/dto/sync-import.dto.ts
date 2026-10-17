import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional } from 'class-validator';

export class SyncImportDto {
  @ApiPropertyOptional({
    description: 'Lokal SQLite cars jadvali yozuvlari',
    example: [
      {
        id: 1,
        model: 'Kia K5',
        year: 2023,
        color: 'Oq',
        plate_number: '01 K 505 KK',
        price: 250000000,
        status: 'stock',
      },
    ],
  })
  @IsOptional()
  @IsArray()
  cars?: any[];

  @ApiPropertyOptional({
    description: 'Lokal SQLite expenses jadvali yozuvlari',
    example: [
      {
        id: 1,
        car_id: 1,
        amount: 1500000,
        note: 'Moy almashtirish',
        date: '2026-10-10',
      },
    ],
  })
  @IsOptional()
  @IsArray()
  expenses?: any[];

  @ApiPropertyOptional({
    description: 'Lokal SQLite sales jadvali yozuvlari',
    example: [
      {
        id: 1,
        car_id: 1,
        buyer_name: 'Ali Valiyev',
        buyer_phone: '+998901234567',
        price: 310000000,
        type: 'plan',
        months: 2,
        down_payment: 0,
        date: '2026-10-17',
      },
    ],
  })
  @IsOptional()
  @IsArray()
  sales?: any[];

  @ApiPropertyOptional({
    description: 'Lokal SQLite payments jadvali yozuvlari',
    example: [
      {
        id: 1,
        sale_id: 1,
        amount: 155000000,
        date: '2026-10-17',
        kind: 'installment',
        method: 'cash',
      },
    ],
  })
  @IsOptional()
  @IsArray()
  payments?: any[];
}
