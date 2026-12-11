import { randomBytes } from 'node:crypto';
import type { SaleSummary } from '../../common/services/sale-summary.types.js';
import { formatDateString } from '../../common/helpers/tashkent-date.helper.js';

/** Ochiq havola tokeni: 32 bayt tasodif → 43 belgili base64url (taxmin qilib bo'lmaydi). */
export function generatePublicToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Faqat tuzilishi to'g'ri tokenlar bazaga so'raladi (qolgani darhol 404). */
export function isWellFormedPublicToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{32,64}$/.test(token);
}

/** Mijozga faqat ismi ko'rsatiladi (familiya, telefon, pasport — yo'q). */
export function firstNameOf(fullName: string): string {
  return (fullName || '').trim().split(/\s+/)[0] ?? '';
}

export interface PublicSaleSource {
  buyerName: string;
  saleDate: Date;
  price: bigint | number;
  downPayment: bigint | number;
  updatedAt: Date;
  car: { model: string; year: number };
  dealership: { name: string };
  payments: Array<{ createdAt: Date; voidedAt?: Date | null }>;
}

/**
 * GET /public/sales/:token javobi. Faqat qarz holati: PASPORT, telefon, xarajat, foyda,
 * to'lovlar tarixi va ichki id'lar HECH QACHON chiqmaydi (oq ro'yxat — faqat shu maydonlar).
 */
export function formatPublicSale(sale: PublicSaleSource, summary: SaleSummary) {
  const times = [
    sale.updatedAt.getTime(),
    ...sale.payments.flatMap((p) => [
      p.createdAt.getTime(),
      p.voidedAt ? p.voidedAt.getTime() : 0,
    ]),
  ];
  return {
    dealership_name: sale.dealership.name,
    buyer_name: firstNameOf(sale.buyerName),
    car: { model: sale.car.model, year: sale.car.year },
    sale_date: formatDateString(sale.saleDate),
    price: Number(sale.price),
    down_payment: Number(sale.downPayment),
    // Boshlang'ich to'lovdan hali olinmagan qism ("qisman", M-2); kechikkanga kirmaydi.
    down_payment_left: summary.down_payment_left,
    schedule: summary.schedule.map((s) => ({
      number: s.number,
      due_date: s.due_date,
      amount: s.amount,
      paid: s.covered,
      left: s.left,
      status: s.state,
    })),
    paid_total: summary.paid,
    remaining: summary.remaining,
    next_due: summary.next
      ? { date: summary.next.due_date, amount: summary.next.left }
      : null,
    overdue:
      summary.overdue_amount > 0
        ? { days: summary.overdue_days, amount: summary.overdue_amount }
        : null,
    updated_at: new Date(Math.max(...times)).toISOString(),
  };
}
