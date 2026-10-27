import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePaymentDto {
  @ApiProperty({ example: 7500000, description: 'Toʻlov summasi (soʻm)' })
  @IsNotEmpty({ message: 'Summa kiritilishi shart' })
  @Type(() => Number)
  @IsNumber()
  @Min(1, { message: 'Summa 0 dan katta boʻlishi kerak' })
  amount!: number;

  @ApiProperty({
    example: '2026-10-17',
    description: 'Toʻlov sanasi (YYYY-MM-DD)',
  })
  @IsNotEmpty({ message: 'Sana kiritilishi shart' })
  @IsString()
  date!: string;

  @ApiProperty({
    example: 'cash',
    enum: ['cash', 'card', 'transfer'],
    description:
      'Toʻlov usuli: cash (Naqd) / card (Karta) / transfer (Oʻtkazma)',
    required: false,
  })
  @IsOptional()
  @IsString()
  method?: 'cash' | 'card' | 'transfer';

  @ApiProperty({ example: '', description: 'Izoh', required: false })
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({
    example: '',
    description: 'Qurilma tokeni (o‘ziga push bormasligi uchun)',
    required: false,
  })
  @IsOptional()
  @IsString()
  device_token?: string;
}
