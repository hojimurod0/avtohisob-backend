import { Prisma, type SaleStatus, type SaleType } from '@prisma/client';
import type { PrismaService } from '../../modules/prisma/prisma.service.js';
import type { MinimalPaymentInput } from './sale-summary.types.js';

/**
 * Hisobot/mijozlar ro'yxati uchun sotuvdan faqat kerakli ustunlar:
 * `calculateSaleSummary` kirishi + ro'yxat qatori (xaridor, mashina modeli/raqami).
 * Pasport, rasm va mashinaning boshqa maydonlari xotiraga yuklanmaydi (P-1).
 */
export const summarySaleSelect = {
  id: true,
  buyerName: true,
  buyerPhone: true,
  type: true,
  saleDate: true,
  price: true,
  downPayment: true,
  actualDownPayment: true,
  months: true,
  firstDueDate: true,
  monthlyPayment: true,
  lastPayment: true,
  financed: true,
  car: { select: { model: true, plate: true } },
  schedules: {
    select: { number: true, dueDate: true, amount: true },
    orderBy: { number: 'asc' },
  },
} satisfies Prisma.SaleSelect;

export type SummarySale = Prisma.SaleGetPayload<{
  select: typeof summarySaleSelect;
}>;

/** Bitta sotuvning bekor qilinmagan to'lovlari, turi bo'yicha jamlangan. */
export type SalePaymentTotals = {
  /** `calculateSaleSummary` uchun: har tur bo'yicha bitta yig'indi qatori. */
  payments: MinimalPaymentInput[];
  /** Oxirgi (eng kech sanali) to'lov sanasi. */
  lastDate: Date | null;
};

const EMPTY_TOTALS: SalePaymentTotals = { payments: [], lastDate: null };

/**
 * `status` enum ustuni bilan to'g'ridan-to'g'ri solishtirish (`status::text IN` emas): planner
 * statistikadan foydalanadi — B salonida (51 000 to'lov) nested loop → hash join, 102 → 74 ms (P-12).
 */
function statusList(statuses: SaleStatus[]) {
  return Prisma.join(statuses.map((st) => Prisma.sql`${st}::"SaleStatus"`));
}

type TotalsRow = {
  sale_id: string;
  kind: string;
  total: bigint;
  last_date: Date;
};

/**
 * Salonning berilgan holatdagi sotuvlari uchun to'lovlarni PostgreSQL'da jamlaydi
 * (`SUM(COALESCE(contract_amount, amount))` — `sumActivePayments` bilan bir xil qoida).
 * Har to'lov qatori o'rniga (sotuv × tur) bo'yicha bitta qator keladi.
 */
export async function loadPaymentTotals(
  prisma: Pick<PrismaService, '$queryRaw'>,
  dealershipId: string,
  statuses: SaleStatus[],
): Promise<Map<string, SalePaymentTotals>> {
  const rows = await prisma.$queryRaw<TotalsRow[]>`
    SELECT p.sale_id,
           p.kind::text AS kind,
           SUM(COALESCE(p.contract_amount, p.amount))::bigint AS total,
           MAX(p.date) AS last_date
    FROM "payments" p
    JOIN "sales" s ON s.id = p.sale_id
    WHERE p.dealership_id = ${dealershipId}
      AND s.dealership_id = ${dealershipId}
      AND p.is_voided = false
      AND s.status IN (${statusList(statuses)})
    GROUP BY p.sale_id, p.kind`;

  const map = new Map<string, SalePaymentTotals>();
  for (const r of rows) {
    let entry = map.get(r.sale_id);
    if (!entry) {
      entry = { payments: [], lastDate: null };
      map.set(r.sale_id, entry);
    }
    entry.payments.push({ kind: r.kind, amount: r.total });
    if (!entry.lastDate || r.last_date > entry.lastDate) {
      entry.lastDate = r.last_date;
    }
  }
  return map;
}

type SaleRow = {
  id: string;
  buyer_name: string;
  buyer_phone: string;
  type: string;
  sale_date: Date;
  price: bigint;
  down_payment: bigint;
  actual_down_payment: bigint | null;
  months: number;
  first_due_date: Date | null;
  monthly_payment: bigint;
  last_payment: bigint;
  financed: bigint;
  car_model: string;
  car_plate: string;
};

type ScheduleRow = {
  sale_id: string;
  number: number;
  due_date: Date;
  amount: bigint;
};

/**
 * `summarySaleSelect` bilan bir xil shakldagi sotuvlar — lekin Prisma relation yuklash
 * (car + schedules) o'rniga ikkita oddiy SQL: B salonida (3 750 sotuv) 190 → ~80 ms (P-12).
 * Tartib aniq: `created_at, id` (avval `findMany` tartibsiz edi — teng qiymatlarda tasodifiy).
 */
export async function loadSummarySales(
  prisma: Pick<PrismaService, '$queryRaw'>,
  dealershipId: string,
  statuses: SaleStatus[],
): Promise<SummarySale[]> {
  const [rows, schedules] = await Promise.all([
    prisma.$queryRaw<SaleRow[]>`
      SELECT s.id, s.buyer_name, s.buyer_phone, s.type::text AS type, s.sale_date,
             s.price, s.down_payment, s.actual_down_payment, s.months, s.first_due_date,
             s.monthly_payment, s.last_payment, s.financed,
             c.model AS car_model, c.plate AS car_plate
      FROM "sales" s
      JOIN "cars" c ON c.id = s.car_id
      WHERE s.dealership_id = ${dealershipId}
        AND s.status IN (${statusList(statuses)})
      ORDER BY s.created_at, s.id`,
    prisma.$queryRaw<ScheduleRow[]>`
      SELECT sc.sale_id, sc.number, sc.due_date, sc.amount
      FROM "sale_schedules" sc
      JOIN "sales" s ON s.id = sc.sale_id
      WHERE s.dealership_id = ${dealershipId}
        AND s.status IN (${statusList(statuses)})
      ORDER BY sc.sale_id, sc.number`,
  ]);

  const bySale = new Map<string, SummarySale['schedules']>();
  for (const r of schedules) {
    let list = bySale.get(r.sale_id);
    if (!list) {
      list = [];
      bySale.set(r.sale_id, list);
    }
    list.push({ number: r.number, dueDate: r.due_date, amount: r.amount });
  }

  return rows.map((r) => ({
    id: r.id,
    buyerName: r.buyer_name,
    buyerPhone: r.buyer_phone,
    type: r.type as SaleType,
    saleDate: r.sale_date,
    price: r.price,
    downPayment: r.down_payment,
    actualDownPayment: r.actual_down_payment,
    months: r.months,
    firstDueDate: r.first_due_date,
    monthlyPayment: r.monthly_payment,
    lastPayment: r.last_payment,
    financed: r.financed,
    car: { model: r.car_model, plate: r.car_plate },
    schedules: bySale.get(r.id) ?? [],
  }));
}

/**
 * Hisobotlar uchun: salon sotuvlari (faqat kerakli ustunlar) va ularning to'lov yig'indilari —
 * uchala so'rov parallel. Tartib: `created_at, id`.
 */
export async function loadSalesWithPaymentTotals(
  prisma: Pick<PrismaService, '$queryRaw'>,
  dealershipId: string,
  statuses: SaleStatus[],
) {
  const [sales, totals] = await Promise.all([
    loadSummarySales(prisma, dealershipId, statuses),
    loadPaymentTotals(prisma, dealershipId, statuses),
  ]);

  return sales.map((sale) => ({
    sale,
    totals: totals.get(sale.id) ?? EMPTY_TOTALS,
  }));
}
