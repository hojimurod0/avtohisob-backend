import type {
  CustomScheduleItem,
  MinimalPaymentInput,
  MinimalSaleInput,
} from './sale-summary.types.js';

/** Amalda olingan boshlang'ich to'lov; kiritilmagan bo'lsa `null` (kelishilgani to'liq olingan). */
export function readActualDownPayment(sale: MinimalSaleInput): number | null {
  return sale.actualDownPayment !== null && sale.actualDownPayment !== undefined
    ? Number(sale.actualDownPayment)
    : null;
}

/** Shartnomaga qo'lda kiritilgan jadval (bazadan `schedules`, so'rovdan `schedule`); bo'lmasa `null`. */
export function pickCustomSchedules(
  sale: MinimalSaleInput,
): CustomScheduleItem[] | null {
  if (Array.isArray(sale.schedules) && sale.schedules.length > 0) {
    return sale.schedules;
  }
  if (Array.isArray(sale.schedule) && sale.schedule.length > 0) {
    return sale.schedule;
  }
  return null;
}

/** Bekor qilinmagan to'lovlar turi bo'yicha yig'indisi (shartnoma valyutasidagi summa bilan). */
export function sumActivePayments(payments: MinimalPaymentInput[]) {
  let downPaid = 0;
  let installmentPaid = 0;
  let cashPaid = 0;

  for (const p of payments) {
    if (p.isVoided) continue;
    const amt = Number(p.contractAmount ?? p.amount);
    const kind = String(p.kind).toLowerCase();

    if (kind === 'down') {
      downPaid += amt;
    } else if (kind === 'installment') {
      installmentPaid += amt;
    } else if (kind === 'cash') {
      cashPaid += amt;
    }
  }

  return { downPaid, installmentPaid, cashPaid };
}

/**
 * Boshlang'ich to'lov kamomadi (M-2): kelishilgan va amalda olingan farqi, keyingi "boshlang'ich"
 * to'lovlar yopgan qismi ayirilgan. Muddati yo'q — hech qachon "kechikkan" emas, faqat qoldiqqa kiradi
 * va boshlang'ich to'lov "qisman" ko'rinadi. Oylik pul avval jadvaldagi oylarni yopadi; kamomadga
 * faqat barcha oylardan ortgan qismi ketadi (`calculateSaleSummary`).
 */
export function downPaymentShortfall(
  isPlan: boolean,
  downPayment: number,
  actualDownPayment: number | null,
  downPaid: number,
): number {
  if (!isPlan || actualDownPayment === null) return 0;
  const shortfall = Math.max(0, downPayment - actualDownPayment);
  const extraDownPaid = Math.max(0, downPaid - actualDownPayment);
  return Math.max(0, shortfall - extraDownPaid);
}
