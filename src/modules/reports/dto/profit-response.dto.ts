import { ApiProperty } from '@nestjs/swagger';

/** Bir davr yoki bir oy foyda ko'rsatkichlari (`profit-report.ts` dagi `ProfitFigures`). */
export class ProfitFiguresDto {
  @ApiProperty({ example: 5, description: 'Sotilgan (bekor qilinmagan, avvalgi emas) mashinalar soni' })
  sales_count!: number;

  @ApiProperty({ example: 4, description: 'Tannarxi maʼlum (foydasi hisoblangan) sotuvlar' })
  known_count!: number;

  @ApiProperty({ example: 1, description: 'Olingan narxi kiritilmagan sotuvlar — foydaga kirmaydi' })
  unknown_count!: number;

  @ApiProperty({ example: 60000, description: 'Barcha sanalgan sotuvlar narxi (tannarxi nomaʼlumlari bilan)' })
  revenue!: number;

  @ApiProperty({ example: 48000, description: 'Tannarxi maʼlum sotuvlar narxi ("Sotildi")' })
  known_revenue!: number;

  @ApiProperty({ example: 40000, description: 'Olingan narx ("Mashina olingan narxi" xarajatlari)' })
  purchase!: number;

  @ApiProperty({ example: 1800, description: 'Sotilgan mashinalarga qilingan boshqa xarajatlar' })
  car_expenses!: number;

  @ApiProperty({ example: 41800, description: 'Tannarx = purchase + car_expenses' })
  cost!: number;

  @ApiProperty({ example: 6200, description: 'Sotuv foydasi = known_revenue − cost' })
  gross_profit!: number;

  @ApiProperty({ example: 1500, description: 'Umumiy (biznes) xarajatlar' })
  overheads!: number;

  @ApiProperty({ example: 3, description: 'Umumiy xarajat yozuvlari soni' })
  overheads_count!: number;

  @ApiProperty({ example: 3300, description: 'Jami xarajatlar = car_expenses + overheads' })
  expenses_total!: number;

  @ApiProperty({ example: 1500, description: 'M-1: bekor qilingan sotuvlardan ushlab qolingan pul (bekor qilingan kuni)' })
  cancel_kept!: number;

  @ApiProperty({ example: 1, description: 'Davrda bekor qilingan (qaytarish yozilgan) sotuvlar' })
  cancel_count!: number;

  @ApiProperty({ example: 4700, description: 'Sof foyda = gross_profit − overheads + cancel_kept (manfiy — zarar)' })
  net_profit!: number;
}

export class ProfitCashBucketDto {
  @ApiProperty({ example: 12000, description: 'Sof kassa: void boʻlmagan toʻlovlar (toʻlov sanasi boʻyicha) − mijozga qaytarilgan (bekor qilingan kuni)' })
  received!: number;

  @ApiProperty({ example: 0, description: 'Mijozga qaytarilgan (bekor qilingan sotuvlar)' })
  refunded!: number;

  @ApiProperty({ example: 2, description: 'Toʻlovlar soni' })
  payments_count!: number;

  @ApiProperty({ example: 1, description: 'Davrda sotilganlar soni (avvalgilar bilan)' })
  sold_count!: number;
}

export class ProfitCashDto {
  @ApiProperty({ example: 20500, description: 'Sof kassa (toʻlovlar − qaytarilgan)' })
  received!: number;

  @ApiProperty({ example: 6, description: 'Jami toʻlovlar soni' })
  payments_count!: number;

  @ApiProperty({ example: 0, description: 'Mijozlarga qaytarilgan (bekor qilingan sotuvlar, qaytarish sanasi boʻyicha)' })
  refunded!: number;

  @ApiProperty({ example: 0, description: 'Qaytarishlar soni' })
  refunds_count!: number;

  @ApiProperty({ type: ProfitCashBucketDto, description: 'Naqdga oʻxshash sotuvlar (type=cash yoki months ≤ 0)' })
  cash_sales!: ProfitCashBucketDto;

  @ApiProperty({ type: ProfitCashBucketDto, description: 'Oyma-oy (nasiya) sotuvlar' })
  plan_sales!: ProfitCashBucketDto;
}

export class ProfitStockExpensesDto {
  @ApiProperty({ example: 900, description: 'Omborda turgan mashinalar xarajatlari (olingan narxsiz)' })
  amount!: number;

  @ApiProperty({ example: 2, description: 'Xarajati bor ombordagi mashinalar soni' })
  cars_count!: number;
}

export class ProfitMonthDto extends ProfitFiguresDto {
  @ApiProperty({ example: '2026-12', description: 'Oy (YYYY-MM)' })
  month!: string;

  @ApiProperty({ example: 12000, description: 'Shu oy naqdga oʻxshash sotuvlardan tushum' })
  cash_received!: number;

  @ApiProperty({ example: 8500, description: 'Shu oy nasiya sotuvlardan tushum' })
  plan_received!: number;

  @ApiProperty({ example: 0, description: 'Shu oy mijozlarga qaytarilgan (cash/plan_received undan keyingi sof)' })
  refunded!: number;
}

export class ProfitReportResponseDto extends ProfitFiguresDto {
  @ApiProperty({ example: '2026-12-01', nullable: true, type: String, description: 'Davr boshi (null — chegarasiz)' })
  from!: string | null;

  @ApiProperty({ example: '2026-12-31', nullable: true, type: String, description: 'Davr oxiri (null — chegarasiz)' })
  to!: string | null;

  @ApiProperty({ example: 'USD', description: 'Summalar valyutasi (konvertatsiya yoʻq)' })
  currency!: string;

  @ApiProperty({ example: 1, description: 'Davrdagi avvalgi (legacy) sotuvlar — foydaga kirmaydi' })
  legacy_count!: number;

  @ApiProperty({ type: ProfitCashDto })
  cash!: ProfitCashDto;

  @ApiProperty({ type: ProfitStockExpensesDto, description: 'Davrga bogʻliq emas' })
  stock_expenses!: ProfitStockExpensesDto;

  @ApiProperty({
    type: [ProfitMonthDto],
    description: 'Faoliyat boʻlgan oylar (oʻsish tartibida; boʻsh oylar yoʻq — klient nol bilan toʻldiradi)',
  })
  by_month!: ProfitMonthDto[];
}
