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
