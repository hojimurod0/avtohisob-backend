import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CashTodayDto {
  @ApiProperty({ example: 3500000, description: 'Bugun yigʻilgan summa' })
  collected!: number;

  @ApiProperty({ example: 2, description: 'Bugungi toʻlovlar soni' })
  count!: number;
}

export class CashThisMonthDto {
  @ApiProperty({ example: 12000000, description: 'Shu oyda kutilayotgan reja' })
  due!: number;

  @ApiProperty({ example: 8500000, description: 'Shu oyda toʻlanishi qolgan summa' })
  left!: number;
}

export class CashOverdueDto {
  @ApiProperty({ example: 7500000, description: 'Jami kechikkan qarz summasi' })
  total!: number;

  @ApiProperty({ example: 3, description: 'Kechiktirgan mijozlar soni' })
  count!: number;
}

export class CashUpcomingMonthDto {
  @ApiProperty({ example: '2026-11', description: 'Oy (YYYY-MM)' })
  month!: string;

  @ApiProperty({ example: 'Noyabr', description: 'Oy nomi' })
  title!: string;

  @ApiProperty({ example: 15000000, description: 'Kutilayotgan summa' })
  amount!: number;

  @ApiProperty({ example: 5, description: 'Toʻlovchilar soni' })
  count!: number;
}

export class CashCarsStatsDto {
  @ApiProperty({ example: 12, description: 'Mavjud mashinalar' })
  in_stock!: number;

  @ApiProperty({ example: 4, description: 'Shu oyda sotilgan mashinalar' })
  sold_this_month!: number;

  @ApiProperty({ example: 38, description: 'Jami sotilgan mashinalar' })
  sold_total!: number;
}

export class CashReportResponseDto {
  @ApiProperty({ example: '2026-10-18', description: 'Hisobot sanasi' })
  date!: string;

  @ApiProperty({ example: 450000000, description: 'Koʻchadagi jami pul (qarzlar)' })
  street_money!: number;

  @ApiProperty({ type: CashTodayDto, description: 'Bugungi tushum statistikasi' })
  today!: CashTodayDto;

  @ApiProperty({ type: CashThisMonthDto, description: 'Shu oy kutilayotgan toʻlovlar' })
  this_month!: CashThisMonthDto;

  @ApiProperty({ type: CashOverdueDto, description: 'Kechikkan toʻlovlar' })
  overdue!: CashOverdueDto;

  @ApiProperty({ type: [CashUpcomingMonthDto], description: 'Kelgusi oylar taqvimi' })
  months!: CashUpcomingMonthDto[];

  @ApiProperty({ type: CashCarsStatsDto, description: 'Avtomobillar statistikasi' })
  cars!: CashCarsStatsDto;
}

export class ReportCarSimpleDto {
  @ApiProperty({ example: 'Chevrolet Cobalt' })
  model!: string;

  @ApiProperty({ example: '01A777AA' })
  plate!: string;
}

export class TodayPaymentItemDto {
  @ApiProperty({ example: 'uuid' })
  payment_id!: string;

  @ApiProperty({ example: 'uuid' })
  sale_id!: string;

  @ApiProperty({ example: 'Abror Toshmatov' })
  buyer_name!: string;

  @ApiProperty({ example: '+998901234567' })
  buyer_phone!: string;

  @ApiProperty({ type: ReportCarSimpleDto })
  car!: ReportCarSimpleDto;

  @ApiProperty({ example: 2500000 })
  amount!: number;

  @ApiProperty({ example: 'installment' })
  kind!: string;

  @ApiProperty({ example: 'cash' })
  method!: string;

  @ApiProperty({ example: 'KV-10023' })
  receipt_number!: string;

  @ApiProperty({ example: '2026-10-18T14:30:00.000Z' })
  created_at!: Date;
}

export class MonthReportItemDto {
  @ApiProperty({ example: 'uuid' })
  sale_id!: string;

  @ApiProperty({ example: 'Abror Toshmatov' })
  buyer_name!: string;

  @ApiProperty({ type: ReportCarSimpleDto })
  car!: ReportCarSimpleDto;

  @ApiProperty({ example: '2026-11-15' })
  due_date!: string;

  @ApiProperty({ example: 3500000 })
  amount!: number;

  @ApiProperty({ example: 3500000 })
  left!: number;

  @ApiProperty({ example: false })
  overdue!: boolean;
}

export class OverdueReportItemDto {
  @ApiProperty({ example: 'uuid' })
  sale_id!: string;

  @ApiProperty({ example: 'Abror Toshmatov' })
  buyer_name!: string;

  @ApiProperty({ example: '+998901234567' })
  buyer_phone!: string;

  @ApiProperty({ type: ReportCarSimpleDto })
  car!: ReportCarSimpleDto;

  @ApiProperty({ example: 12, description: 'Kechikkan kunlar soni' })
  overdue_days!: number;

  @ApiProperty({ example: 7500000, description: 'Kechikkan summa' })
  overdue_amount!: number;

  @ApiPropertyOptional({ example: 25000000, description: 'Jami qolgan qarz' })
  remaining?: number;
}
