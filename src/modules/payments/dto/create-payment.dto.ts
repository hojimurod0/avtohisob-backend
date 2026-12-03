import { ApiProperty } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../common/decorators/calendar-date.decorator.js';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { IsMoney } from '../../../common/decorators/money.decorator.js';

export class CreatePaymentDto {
  @ApiProperty({ example: 1000, description: 'Toʻlov summasi ($)' })
  @IsNotEmpty({ message: 'Summa kiritilishi shart' })
  @IsMoney(1)
  amount!: number;

  @ApiProperty({
    example: '2026-10-17',
    description: 'Toʻlov sanasi (YYYY-MM-DD)',
  })
  @IsNotEmpty({ message: 'Sana kiritilishi shart' })
  @IsString()
  @IsCalendarDate()
  date!: string;

  @ApiProperty({
    example: 'cash',
    enum: ['cash', 'card', 'transfer'],
    description:
      'Toʻlov usuli: cash (Naqd) / card (Karta) / transfer (Oʻtkazma)',
    required: false,
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsIn(['cash', 'card', 'transfer'], {
    message: 'Toʻlov usuli cash, card yoki transfer boʻlishi kerak',
  })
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
