import { ApiProperty } from '@nestjs/swagger';

export class ClientCarDto {
  @ApiProperty({ example: 'Chevrolet Cobalt' })
  model!: string;

  @ApiProperty({ example: '01A777AA' })
  plate!: string;
}

export class ClientItemResponseDto {
  @ApiProperty({ example: 'uuid' })
  sale_id!: string;

  @ApiProperty({ example: 'Abror Toshmatov' })
  buyer_name!: string;

  @ApiProperty({ example: '+998901234567' })
  buyer_phone!: string;

  @ApiProperty({ type: ClientCarDto })
  car!: ClientCarDto;

  @ApiProperty({ example: 45000000, description: 'Qolgan jami qarz' })
  remaining!: number;

  @ApiProperty({ example: true, description: 'Kechikkan qarzi bormi' })
  is_overdue!: boolean;

  @ApiProperty({ example: '2026-10-18', description: 'Oxirgi toʻlov yoki sotuv sanasi' })
  last_activity!: string;
}

export class DebtorOverdueItemDto {
  @ApiProperty({ example: 'uuid' })
  sale_id!: string;

  @ApiProperty({ example: 'Abror Toshmatov' })
  buyer_name!: string;

  @ApiProperty({ example: '+998901234567' })
  buyer_phone!: string;

  @ApiProperty({ type: ClientCarDto })
  car!: ClientCarDto;

  @ApiProperty({ example: 10, description: 'Kechikkan kunlar' })
  overdue_days!: number;

  @ApiProperty({ example: 7500000, description: 'Kechikkan summa' })
  overdue_amount!: number;
}

export class DebtorDueTodayItemDto {
  @ApiProperty({ example: 'uuid' })
  sale_id!: string;

  @ApiProperty({ example: 'Vali Aliyev' })
  buyer_name!: string;

  @ApiProperty({ example: '+998911234567' })
  buyer_phone!: string;

  @ApiProperty({ type: ClientCarDto })
  car!: ClientCarDto;

  @ApiProperty({ example: 3500000, description: 'Bugun toʻlanishi kerak boʻlgan summa' })
  amount!: number;
}

export class DebtorsResponseDto {
  @ApiProperty({ example: 2, description: 'Kechiktirganlar soni' })
  overdue_count!: number;

  @ApiProperty({ example: 7500000, description: 'Jami kechikkan summa' })
  overdue_total!: number;

  @ApiProperty({ type: [DebtorOverdueItemDto], description: 'Kechikkan mijozlar roʻyxati' })
  overdue!: DebtorOverdueItemDto[];

  @ApiProperty({ type: [DebtorDueTodayItemDto], description: 'Bugun toʻlashi kerak boʻlganlar roʻyxati' })
  due_today!: DebtorDueTodayItemDto[];
}
