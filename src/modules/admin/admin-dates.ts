/** Obuna sanalari Toshkent vaqti bo'yicha (UTC+5, yozgi vaqt yo'q) — CLI (dealers-lib.mjs) bilan bir xil. */
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;

/** `YYYY-MM-DD` to'g'ri kalendar kunimi. */
export function isValidYmd(ymd: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return (
    y >= 2000 &&
    y <= 2200 &&
    t.getUTCFullYear() === y &&
    t.getUTCMonth() === mo - 1 &&
    t.getUTCDate() === d
  );
}

/** Obuna shu kun oxirigacha (Toshkent 23:59:59.999) amal qiladi. */
export function endOfTashkentDay(ymd: string): Date {
  const [y, mo, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d, 23, 59, 59, 999) - TASHKENT_OFFSET_MS);
}

/**
 * A-1: obuna tugash payti — boshlanish kuni + `months` oy (oy oxiri qisqartiriladi: 31-yanvar + 1 = 28/29-fevral),
 * shu kun oxirigacha (Toshkent). Boshlanish: hozirgi `paidUntil` (hali o'tmagan bo'lsa) yoki bugun.
 */
export function subscriptionEnd(
  paidUntil: Date | null,
  months: number,
  now: Date = new Date(),
): Date {
  const start = paidUntil && paidUntil.getTime() > now.getTime() ? paidUntil : now;
  const [y, m, d] = tashkentYmd(start).split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  const ymd = `${ny}-${String(nm + 1).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
  return endOfTashkentDay(ymd);
}

/** Date → Toshkent bo'yicha `YYYY-MM-DD`. */
export function tashkentYmd(date: Date): string {
  return new Date(date.getTime() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}

export const TRIAL_DAYS_MAX = 366;

export type SubscriptionKind = 'trial' | 'months' | 'manual';

export interface SubscriptionTermInput {
  months?: number;
  days?: number;
  until?: string;
}

export interface ResolvedSubscription {
  kind: SubscriptionKind;
  months: number | null;
  days: number | null;
  /** Qo'lda kiritilgan tugash sanasi (`YYYY-MM-DD`), aks holda null. */
  until: string | null;
  paidUntil: Date;
}

/** Boshlanish: hozirgi `paidUntil` (hali o'tmagan bo'lsa) yoki hozir. */
function baseOf(paidUntil: Date | null, now: Date): Date {
  return paidUntil && paidUntil.getTime() > now.getTime() ? paidUntil : now;
}

/** Boshlanish kuni + `days` kun, shu kun oxirigacha (Toshkent). */
export function subscriptionEndDays(paidUntil: Date | null, days: number, now: Date = new Date()): Date {
  const [y, m, d] = tashkentYmd(baseOf(paidUntil, now)).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return endOfTashkentDay(t.toISOString().slice(0, 10));
}

/**
 * Muddat turi: aynan bittasi — `months` (oy), `days` (sinov, kun) yoki `until` (qo'lda tugash sanasi,
 * Toshkent, bugundan keyin). Xato bo'lsa `Error(message)` tashlaydi.
 */
export function resolveSubscription(
  input: SubscriptionTermInput,
  paidUntil: Date | null,
  now: Date = new Date(),
): ResolvedSubscription {
  const given = [input.months, input.days, input.until].filter((v) => v !== undefined && v !== null);
  if (given.length !== 1) {
    throw new Error('Muddat: aynan bittasini tanlang — oylar (months), kunlar (days) yoki sana (until)');
  }
  if (input.months != null) {
    return { kind: 'months', months: input.months, days: null, until: null, paidUntil: subscriptionEnd(paidUntil, input.months, now) };
  }
  if (input.days != null) {
    return { kind: 'trial', months: null, days: input.days, until: null, paidUntil: subscriptionEndDays(paidUntil, input.days, now) };
  }
  const until = String(input.until);
  if (!isValidYmd(until)) throw new Error(`Bunday sana yoʻq: ${until}`);
  if (until <= tashkentYmd(now)) throw new Error('Tugash sanasi bugundan keyin boʻlishi kerak');
  if (until > tashkentYmd(subscriptionEnd(null, 120, now))) throw new Error('Tugash sanasi juda uzoq (ko‘pi bilan 120 oy)');
  return { kind: 'manual', months: null, days: null, until, paidUntil: endOfTashkentDay(until) };
}
