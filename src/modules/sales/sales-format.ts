import type {
  Car,
  Prisma,
  Sale,
  SaleSchedule,
  SaleStatus,
} from '@prisma/client';
import type { SaleSummary } from '../../common/services/sale-summary.service.js';
import {
  formatCreatedBy,
  type formatPaymentItem,
} from '../../common/helpers/format.helper.js';
import { formatDateString } from '../../common/helpers/tashkent-date.helper.js';
import { cancelledSummary, formatCancel } from './sales-cancel.js';
import type { GetSalesDto } from './dto/get-sales.dto.js';

/** API javobiga chiqadigan sotuv: mashina va (bo'lsa) jadval bilan birga. */
export type FormattableSale = Sale & {
  car: Pick<Car, 'id' | 'model' | 'year' | 'plate'> &
    Partial<Pick<Car, 'color' | 'mileage'>>;
  schedules?: SaleSchedule[];
};

export type FormattedPayment = ReturnType<typeof formatPaymentItem>;

/** Sotuv javobidagi mashina: `formatSale` ishlatadigan maydonlargina (P-4). */
export const saleCarSelect = {
  id: true,
  model: true,
  year: true,
  plate: true,
  color: true,
  mileage: true,
} satisfies Prisma.CarSelect;

/** Ro'yxatda `calculateSaleSummary` uchun to'lovdan kerakli ustunlar (P-4). */
export const summaryPaymentSelect = {
  amount: true,
  kind: true,
  contractAmount: true,
  isVoided: true,
} satisfies Prisma.PaymentSelect;

/** Sotuv paytidagi mashina egasi (sotuvchi) ma'lumotining nusxasi — shartnomada o'zgarmay qoladi. */
export function prevOwnerSnapshot(car: {
  sellerName: string | null;
  sellerPhone: string | null;
  sellerPassport: string | null;
  sellerPinfl: string | null;
}) {
  return {
    prevOwnerName: car.sellerName ?? '',
    prevOwnerPhone: car.sellerPhone ?? '',
    prevOwnerPassport: car.sellerPassport ?? '',
    prevOwnerPinfl: car.sellerPinfl ?? '',
  };
}

export function formatSale(
  sale: FormattableSale,
  rawSummary: SaleSummary,
  payments?: FormattedPayment[],
) {
  // M-1: bekor qilingan sotuvda qoldiq/kechikish yo'q; qaytarilgan va ushlab qolingan — `cancel` blokida.
  const cancel = formatCancel(sale, rawSummary.paid);
  const summary = cancel ? cancelledSummary(rawSummary) : rawSummary;
  return {
    id: sale.id,
    car_id: sale.carId,
    car: {
      id: sale.car.id,
      model: sale.car.model,
      year: sale.car.year,
      plate: sale.car.plate,
      color: sale.car.color ?? '',
      mileage: sale.car.mileage ?? null,
    },
    buyer_name: sale.buyerName,
    buyer_phone: sale.buyerPhone,
    passport_number: sale.passportNumber || '',
    passport_pinfl: sale.passportPinfl || '',
    passport_photo: sale.passportPhoto || '',
    passport_photo_back: sale.passportPhotoBack || '',
    prev_owner_name: sale.prevOwnerName || '',
    prev_owner_phone: sale.prevOwnerPhone || '',
    prev_owner_passport: sale.prevOwnerPassport || '',
    prev_owner_pinfl: sale.prevOwnerPinfl || '',
    type: String(sale.type).toLowerCase(),
    sale_date: formatDateString(sale.saleDate),
    price: Number(sale.price),
    down_payment: Number(sale.downPayment),
    actual_down_payment:
      sale.actualDownPayment !== null ? Number(sale.actualDownPayment) : null,
    months: sale.months,
    first_due_date: sale.firstDueDate
      ? formatDateString(sale.firstDueDate)
      : null,
    rate_percent: Number(sale.ratePercent ?? 0),
    monthly_payment: Number(sale.monthlyPayment),
    last_payment: Number(sale.lastPayment),
    financed: Number(sale.financed),
    currency: sale.currency,
    note: sale.note,
    status: String(sale.status).toLowerCase(),
    is_legacy: Boolean(sale.isLegacy),
    schedule:
      sale.schedules && sale.schedules.length > 0
        ? sale.schedules.map((s) => ({
            number: s.number,
            due_date: formatDateString(s.dueDate),
            amount: Number(s.amount),
          }))
        : null,
    created_by: formatCreatedBy(sale),
    // Mijozga ochiq qarz havolasi (F3): manzil — <WEB_URL>/q/<token>.
    public_link: sale.publicToken
      ? {
          token: sale.publicToken,
          created_at: sale.publicTokenAt ? sale.publicTokenAt.toISOString() : null,
        }
      : null,
    created_at: sale.createdAt,
    cancel,
    summary,
    ...(payments !== undefined ? { payments } : {}),
  };
}

/** GET /sales filtri: holat, avvalgi (legacy) belgisi va qidiruv matni. */
export function buildSalesWhere(
  dealershipId: string,
  query: GetSalesDto,
): Prisma.SaleWhereInput {
  const where: Prisma.SaleWhereInput = {
    dealershipId,
  };

  if (query.status && query.status.toLowerCase() !== 'all') {
    where.status = query.status.toUpperCase() as SaleStatus;
  }

  if (
    query.legacy !== undefined &&
    query.legacy !== null &&
    query.legacy !== ''
  ) {
    const isLegacyBool =
      query.legacy === true ||
      String(query.legacy).toLowerCase() === 'true' ||
      String(query.legacy) === '1';
    const isNotLegacyBool =
      query.legacy === false ||
      String(query.legacy).toLowerCase() === 'false' ||
      String(query.legacy) === '0';

    if (isLegacyBool) {
      where.isLegacy = true;
    } else if (isNotLegacyBool) {
      where.isLegacy = false;
    }
  }

  if (query.q && query.q.trim()) {
    const search = query.q.trim();
    where.OR = [
      { buyerName: { contains: search, mode: 'insensitive' } },
      { buyerPhone: { contains: search } },
      { car: { plate: { contains: search, mode: 'insensitive' } } },
      { car: { model: { contains: search, mode: 'insensitive' } } },
    ];
  }

  return where;
}
