/**
 * BL-01: davr bo'yicha foyda, sof foyda va kassa ko'rsatkichlari — PostgreSQL agregatsiyasi bilan.
 *
 * Qoidalar veb `frontend/src/lib/costs.ts` + `ProfitPage.tsx` (va mobil `costs.dart`) bilan AYNAN bir xil:
 *  - davr — sotuv sanasi (`sale_date`) bo'yicha; umumiy xarajat — o'z sanasi bo'yicha; chegaralar kiradi;
 *  - bekor qilingan (`CANCELLED`) sotuvlar sotuv/foydaga kirmaydi (mashina omborga qaytgan). M-1: ularning
 *    to'lovlari kassada o'z sanasida qoladi, mijozga qaytarilgan summa bekor qilingan kuni kassadan chiqim,
 *    ushlab qolingan (to'langan − qaytarilgan) — shu kuni daromad (`cancel_kept`, sof foydaga qo'shiladi).
 *    Eski bekor qilishlarda (`refund_amount` NULL) to'lovlar void — ular kirmaydi;
 *  - avvalgi (legacy) sotuvlar foydaga kirmaydi (faqat `legacy_count`), kassa tushumiga esa kiradi;
 *  - naqd va nasiya foydada farqlanmaydi: tushum = shartnoma narxi (`sale.price`);
 *  - tannarx = mashinaning barcha xarajatlari; shundan "Mashina olingan narxi" — olingan narx, qolgani —
 *    mashina xarajatlari. Formula: foyda = sotuv narxi − (olingan narx + mashina xarajatlari);
 *  - olingan narx yozuvi yo'q (≤ 0) yoki mashina topilmadi — tannarxi noma'lum: foyda hisoblanmaydi,
 *    `unknown_count` va `revenue` ga kiradi, `known_revenue`/tannarx/foydaga kirmaydi;
 *  - sof foyda = sotuv foydasi − davrdagi umumiy xarajatlar;
 *  - valyuta konvertatsiyasi yo'q (hamma summa shartnoma valyutasida).
 * Har so'rovda `dealership_id` sharti bor — boshqa salon ma'lumoti kirmaydi.
 */
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import { PURCHASE_EXPENSE_TITLE } from '../../common/helpers/staff-access.helper.js';

/** Sarlavha solishtirish: JS'dagi `title.trim().toLowerCase()` (xarajat saqlanganda sarlavha `trim` qilinadi). */
const PURCHASE_LOWER = PURCHASE_EXPENSE_TITLE.toLowerCase();

export type ProfitDb = Pick<PrismaService, '$queryRaw'>;

export interface ProfitRange {
  from?: string;
  to?: string;
}

/** Bir davr (yoki bir oy) ko'rsatkichlari. */
export interface ProfitFigures {
  /** Davrda sotilgan (bekor qilinmagan, avvalgi emas) mashinalar soni. */
  sales_count: number;
  /** Tannarxi ma'lum (foydasi hisoblangan) sotuvlar. */
  known_count: number;
  /** Olingan narxi kiritilmagan sotuvlar — foydaga kirmaydi. */
  unknown_count: number;
  /** Barcha sanalgan sotuvlar narxi (tannarxi noma'lumlari bilan). */
  revenue: number;
  /** Tannarxi ma'lum sotuvlar narxi ("Sotildi"). */
  known_revenue: number;
  /** Olingan narx ("Olindi"). */
  purchase: number;
  /** Sotilgan mashinalarga qilingan xarajatlar (ta'mir, hujjat...). */
  car_expenses: number;
  /** Tannarx = purchase + car_expenses. */
  cost: number;
  /** Sotuv foydasi = known_revenue − cost. */
  gross_profit: number;
  /** Umumiy (biznes) xarajatlar. */
  overheads: number;
  overheads_count: number;
  /** Jami xarajatlar = car_expenses + overheads (veb "Xarajatlar" plitkasi). */
  expenses_total: number;
  /** M-1: bekor qilingan sotuvlardan ushlab qolingan pul (to'langan − qaytarilgan), bekor qilingan kuni. */
  cancel_kept: number;
  /** Davrda bekor qilingan (qaytarish yozilgan) sotuvlar soni. */
  cancel_count: number;
  /** Sof foyda = gross_profit − overheads + cancel_kept. */
  net_profit: number;
}

export interface CashBucket {
  /**
   * Kassa: void bo'lmagan to'lovlar (`COALESCE(contract_amount, amount)`, to'lov sanasi bo'yicha)
   * minus mijozga qaytarilgan summa (bekor qilingan kuni) — M-1.
   */
  received: number;
  /** Shu turdagi bekor qilingan sotuvlarda mijozga qaytarilgan summa (davrda). */
  refunded: number;
  payments_count: number;
  /** Davrda sotilgan (avvalgi bilan, bekor qilinmagan) shu turdagi sotuvlar. */
  sold_count: number;
}

export interface ProfitCash {
  /** Sof kassa = to'lovlar − qaytarilgan. */
  received: number;
  payments_count: number;
  /** Mijozlarga qaytarilgan (bekor qilingan sotuvlar), qaytarish sanasi bo'yicha. */
  refunded: number;
  refunds_count: number;
  /** Naqdga o'xshash: `type = CASH` yoki `months ≤ 0` (veb `isCashLike`). */
  cash_sales: CashBucket;
  /** Oyma-oy (nasiya) sotuvlar. */
  plan_sales: CashBucket;
}

export interface ProfitMonth extends ProfitFigures {
  /** `YYYY-MM`. */
  month: string;
  cash_received: number;
  plan_received: number;
  /** Shu oyda mijozlarga qaytarilgan (cash/plan_received allaqachon shundan keyingi sof). */
  refunded: number;
}

export interface ProfitReport extends ProfitFigures {
  from: string | null;
  to: string | null;
  currency: string;
  /** Davrdagi avvalgi (tarixdan kiritilgan) sotuvlar — foydaga kirmaydi. */
  legacy_count: number;
  cash: ProfitCash;
  /** Omborda turgan (hali sotilmagan) mashinalar xarajatlari (olingan narxsiz) — davrga bog'liq emas. */
  stock_expenses: { amount: number; cars_count: number };
  /** Faqat faoliyat bo'lgan oylar (sotuv, umumiy xarajat yoki tushum), o'sish tartibida; bo'sh oylar yo'q. */
  by_month: ProfitMonth[];
}

type SalesRow = {
  month: string;
  sales_count: number;
  known_count: number;
  legacy_count: number;
  revenue: bigint;
  known_revenue: bigint;
  purchase: bigint;
  car_expenses: bigint;
};
type OverheadRow = { month: string; amount: bigint; count: number };
type CashRow = {
  month: string;
  cash_like: boolean;
  received: bigint;
  payments_count: number;
};
type SoldRow = { month: string; cash_like: boolean; sold_count: number };
type RefundRow = {
  month: string;
  cash_like: boolean;
  refunded: bigint;
  refunds_count: number;
  kept: bigint;
  cancel_count: number;
};
type StockRow = { amount: bigint | null; cars_count: number };

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/** `col` ustuniga davr sharti (sana satri `::date` ga keltiriladi). */
function rangeSql(col: Prisma.Sql, { from, to }: ProfitRange) {
  const parts: Prisma.Sql[] = [];
  if (from) parts.push(Prisma.sql`${col} >= ${from}::date`);
  if (to) parts.push(Prisma.sql`${col} <= ${to}::date`);
  return parts.length ? Prisma.sql`AND ${Prisma.join(parts, ' AND ')}` : Prisma.empty;
}

/** Sotuvlar foydasi oylar bo'yicha (bitta so'rov: mashina xarajatlari ham shu yerda jamlanadi). */
function loadSales(db: ProfitDb, dealershipId: string, range: ProfitRange) {
  return db.$queryRaw<SalesRow[]>`
    WITH s AS (
      SELECT s.id, s.car_id, s.price, s.sale_date, s.is_legacy
      FROM "sales" s
      WHERE s.dealership_id = ${dealershipId}
        AND s.status <> 'CANCELLED'
        ${rangeSql(Prisma.sql`s.sale_date`, range)}
    ),
    c AS (
      SELECT e.car_id,
             SUM(e.amount) AS total,
             COALESCE(SUM(e.amount) FILTER (WHERE lower(btrim(e.title)) = ${PURCHASE_LOWER}), 0) AS purchase
      FROM "car_expenses" e
      JOIN "cars" car ON car.id = e.car_id
        AND car.dealership_id = ${dealershipId}
        AND car.deleted_at IS NULL
      WHERE e.dealership_id = ${dealershipId}
        AND e.car_id IN (SELECT car_id FROM s WHERE NOT is_legacy)
      GROUP BY e.car_id
    ),
    r AS (
      SELECT to_char(s.sale_date, 'YYYY-MM') AS month,
             s.is_legacy,
             s.price,
             COALESCE(c.purchase, 0) AS purchase,
             COALESCE(c.total, 0) AS total,
             COALESCE(c.purchase, 0) > 0 AS known
      FROM s LEFT JOIN c ON c.car_id = s.car_id
    )
    SELECT month,
           (COUNT(*) FILTER (WHERE NOT is_legacy))::int AS sales_count,
           (COUNT(*) FILTER (WHERE NOT is_legacy AND known))::int AS known_count,
           (COUNT(*) FILTER (WHERE is_legacy))::int AS legacy_count,
           COALESCE(SUM(price) FILTER (WHERE NOT is_legacy), 0)::bigint AS revenue,
           COALESCE(SUM(price) FILTER (WHERE NOT is_legacy AND known), 0)::bigint AS known_revenue,
           COALESCE(SUM(purchase) FILTER (WHERE NOT is_legacy AND known), 0)::bigint AS purchase,
           COALESCE(SUM(total - purchase) FILTER (WHERE NOT is_legacy AND known), 0)::bigint AS car_expenses
    FROM r
    GROUP BY month
    ORDER BY month`;
}

function loadOverheads(db: ProfitDb, dealershipId: string, range: ProfitRange) {
  return db.$queryRaw<OverheadRow[]>`
    SELECT to_char(o.date, 'YYYY-MM') AS month,
           COALESCE(SUM(o.amount), 0)::bigint AS amount,
           COUNT(*)::int AS count
    FROM "overheads" o
    WHERE o.dealership_id = ${dealershipId}
      ${rangeSql(Prisma.sql`o.date`, range)}
    GROUP BY 1
    ORDER BY 1`;
}

/** Kassa: to'lov sanasi bo'yicha tushum (naqdga o'xshash / nasiya). */
function loadCash(db: ProfitDb, dealershipId: string, range: ProfitRange) {
  return db.$queryRaw<CashRow[]>`
    SELECT to_char(p.date, 'YYYY-MM') AS month,
           (s.type = 'CASH' OR s.months <= 0) AS cash_like,
           COALESCE(SUM(COALESCE(p.contract_amount, p.amount)), 0)::bigint AS received,
           COUNT(*)::int AS payments_count
    FROM "payments" p
    JOIN "sales" s ON s.id = p.sale_id AND s.dealership_id = ${dealershipId}
    WHERE p.dealership_id = ${dealershipId}
      AND p.is_voided = false
      ${rangeSql(Prisma.sql`p.date`, range)}
    GROUP BY 1, 2
    ORDER BY 1`;
}

/** Kassa: davrda sotilganlar soni (avvalgilar bilan) turi bo'yicha. */
function loadSold(db: ProfitDb, dealershipId: string, range: ProfitRange) {
  return db.$queryRaw<SoldRow[]>`
    SELECT to_char(s.sale_date, 'YYYY-MM') AS month,
           (s.type = 'CASH' OR s.months <= 0) AS cash_like,
           COUNT(*)::int AS sold_count
    FROM "sales" s
    WHERE s.dealership_id = ${dealershipId}
      AND s.status <> 'CANCELLED'
      ${rangeSql(Prisma.sql`s.sale_date`, range)}
    GROUP BY 1, 2`;
}

/**
 * M-1: bekor qilingan sotuvlar (qaytarish yozilganlari) bekor qilingan kun bo'yicha: qaytarilgan summa
 * (kassadan chiqim) va ushlab qolingan = jami to'langan − qaytarilgan (daromad).
 */
function loadRefunds(db: ProfitDb, dealershipId: string, range: ProfitRange) {
  return db.$queryRaw<RefundRow[]>`
    SELECT to_char(s.refund_date, 'YYYY-MM') AS month,
           (s.type = 'CASH' OR s.months <= 0) AS cash_like,
           COALESCE(SUM(s.refund_amount), 0)::bigint AS refunded,
           (COUNT(*) FILTER (WHERE s.refund_amount > 0))::int AS refunds_count,
           COALESCE(SUM(GREATEST(COALESCE(pp.paid, 0) - s.refund_amount, 0)), 0)::bigint AS kept,
           COUNT(*)::int AS cancel_count
    FROM "sales" s
    LEFT JOIN LATERAL (
      SELECT SUM(COALESCE(p.contract_amount, p.amount)) AS paid
      FROM "payments" p
      WHERE p.sale_id = s.id
        AND p.dealership_id = ${dealershipId}
        AND p.is_voided = false
    ) pp ON true
    WHERE s.dealership_id = ${dealershipId}
      AND s.status = 'CANCELLED'
      AND s.refund_amount IS NOT NULL
      AND s.refund_date IS NOT NULL
      ${rangeSql(Prisma.sql`s.refund_date`, range)}
    GROUP BY 1, 2
    ORDER BY 1`;
}

/** Ombordagi mashinalar xarajatlari (olingan narx yozuvisiz). */
function loadStock(db: ProfitDb, dealershipId: string) {
  return db.$queryRaw<StockRow[]>`
    SELECT COALESCE(SUM(x.extra), 0)::bigint AS amount,
           (COUNT(*) FILTER (WHERE x.extra > 0))::int AS cars_count
    FROM (
      SELECT car.id,
             COALESCE(SUM(e.amount) FILTER (WHERE lower(btrim(e.title)) <> ${PURCHASE_LOWER}), 0) AS extra
      FROM "cars" car
      LEFT JOIN "car_expenses" e ON e.car_id = car.id AND e.dealership_id = ${dealershipId}
      WHERE car.dealership_id = ${dealershipId}
        AND car.status = 'STOCK'
        AND car.deleted_at IS NULL
      GROUP BY car.id
    ) x`;
}

const emptyFigures = (): ProfitFigures => ({
  sales_count: 0,
  known_count: 0,
  unknown_count: 0,
  revenue: 0,
  known_revenue: 0,
  purchase: 0,
  car_expenses: 0,
  cost: 0,
  gross_profit: 0,
  overheads: 0,
  overheads_count: 0,
  expenses_total: 0,
  cancel_kept: 0,
  cancel_count: 0,
  net_profit: 0,
});

/** Hosila maydonlarni (unknown, cost, foyda, sof foyda) asosiy yig'indilardan to'ldiradi. */
function finish<T extends ProfitFigures>(f: T): T {
  f.unknown_count = f.sales_count - f.known_count;
  f.cost = f.purchase + f.car_expenses;
  f.gross_profit = f.known_revenue - f.cost;
  f.expenses_total = f.car_expenses + f.overheads;
  f.net_profit = f.gross_profit - f.overheads + f.cancel_kept;
  return f;
}

export interface ProfitRows {
  sales: SalesRow[];
  overheads: OverheadRow[];
  cash: CashRow[];
  sold: SoldRow[];
  stock: StockRow[];
  /** Eski chaqiruvlar (testlar) uchun ixtiyoriy. */
  refunds?: RefundRow[];
}

/** SQL natijalaridan javobni yig'adi (sof funksiya — unit testlar shu yerni tekshiradi). */
export function assembleProfitReport(range: ProfitRange, rows: ProfitRows): ProfitReport {
  const months = new Map<string, ProfitMonth>();
  const monthOf = (key: string) => {
    let m = months.get(key);
    if (!m) {
      m = { month: key, ...emptyFigures(), cash_received: 0, plan_received: 0, refunded: 0 };
      months.set(key, m);
    }
    return m;
  };

  let legacyCount = 0;
  for (const r of rows.sales) {
    legacyCount += r.legacy_count;
    if (r.sales_count === 0) continue; // faqat avvalgi sotuvlar bo'lgan oy — foyda diagrammasiga kirmaydi
    const m = monthOf(r.month);
    m.sales_count += r.sales_count;
    m.known_count += r.known_count;
    m.revenue += n(r.revenue);
    m.known_revenue += n(r.known_revenue);
    m.purchase += n(r.purchase);
    m.car_expenses += n(r.car_expenses);
  }
  for (const r of rows.overheads) {
    const m = monthOf(r.month);
    m.overheads += n(r.amount);
    m.overheads_count += r.count;
  }

  const cash: ProfitCash = {
    received: 0,
    payments_count: 0,
    refunded: 0,
    refunds_count: 0,
    cash_sales: { received: 0, refunded: 0, payments_count: 0, sold_count: 0 },
    plan_sales: { received: 0, refunded: 0, payments_count: 0, sold_count: 0 },
  };
  for (const r of rows.cash) {
    const amount = n(r.received);
    const bucket = r.cash_like ? cash.cash_sales : cash.plan_sales;
    bucket.received += amount;
    bucket.payments_count += r.payments_count;
    cash.received += amount;
    cash.payments_count += r.payments_count;
    const m = monthOf(r.month);
    if (r.cash_like) m.cash_received += amount;
    else m.plan_received += amount;
  }
  for (const r of rows.refunds ?? []) {
    const refunded = n(r.refunded);
    const bucket = r.cash_like ? cash.cash_sales : cash.plan_sales;
    bucket.received -= refunded;
    bucket.refunded += refunded;
    cash.received -= refunded;
    cash.refunded += refunded;
    cash.refunds_count += r.refunds_count;
    const m = monthOf(r.month);
    if (r.cash_like) m.cash_received -= refunded;
    else m.plan_received -= refunded;
    m.refunded += refunded;
    m.cancel_kept += n(r.kept);
    m.cancel_count += r.cancel_count;
  }
  for (const r of rows.sold) {
    (r.cash_like ? cash.cash_sales : cash.plan_sales).sold_count += r.sold_count;
  }

  const byMonth = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map(finish);

  const total = emptyFigures();
  for (const m of byMonth) {
    total.sales_count += m.sales_count;
    total.known_count += m.known_count;
    total.revenue += m.revenue;
    total.known_revenue += m.known_revenue;
    total.purchase += m.purchase;
    total.car_expenses += m.car_expenses;
    total.overheads += m.overheads;
    total.overheads_count += m.overheads_count;
    total.cancel_kept += m.cancel_kept;
    total.cancel_count += m.cancel_count;
  }
  finish(total);

  const stock = rows.stock[0];
  return {
    from: range.from || null,
    to: range.to || null,
    currency: 'USD',
    ...total,
    legacy_count: legacyCount,
    cash,
    stock_expenses: { amount: n(stock?.amount), cars_count: stock?.cars_count ?? 0 },
    by_month: byMonth,
  };
}

/** `GET /reports/profit` — 6 ta mustaqil agregat so'rov parallel. */
export async function loadProfitReport(
  db: ProfitDb,
  dealershipId: string,
  range: ProfitRange,
): Promise<ProfitReport> {
  const r: ProfitRange = { from: range.from || undefined, to: range.to || undefined };
  const [sales, overheads, cash, sold, stock, refunds] = await Promise.all([
    loadSales(db, dealershipId, r),
    loadOverheads(db, dealershipId, r),
    loadCash(db, dealershipId, r),
    loadSold(db, dealershipId, r),
    loadStock(db, dealershipId),
    loadRefunds(db, dealershipId, r),
  ]);
  return assembleProfitReport(r, { sales, overheads, cash, sold, stock, refunds });
}
