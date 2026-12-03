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
 * Boshlang'ich to'lov kamomadi: kelishilgan va amalda olingan farqi.
 * Avval keyingi "boshlang'ich" to'lovlar, so'ng oylik to'lovlar shu kamomadni yopadi.
 * `fromInstallment` — oylik to'lovlardan kamomadga ketgan qism, `unpaidShortfall` — hali yopilmagani.
 */
export function downPaymentShortfall(
  isPlan: boolean,
  downPayment: number,
  actualDownPayment: number | null,
  downPaid: number,
  installmentPaid: number,
) {
  const shortfall =
    isPlan && actualDownPayment !== null
      ? Math.max(0, downPayment - actualDownPayment)
      : 0;

  const extraDownPaid =
    actualDownPayment !== null ? Math.max(0, downPaid - actualDownPayment) : 0;

  const leftShortfall = Math.max(0, shortfall - extraDownPaid);
  const fromInstallment = Math.min(installmentPaid, leftShortfall);
  const unpaidShortfall = leftShortfall - fromInstallment;

  return { fromInstallment, unpaidShortfall };
}
