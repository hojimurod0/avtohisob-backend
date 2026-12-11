/**
 * Nasiya to'lov sanalari (O-7). Sof funksiyalar — bazaga, vaqtga va Nest'ga bog'liq emas.
 * Veb (`frontend/src/lib/dates.ts`) va mobil (`lib/core/utils/dates.dart`) dagi formula aynan shu.
 *
 * To'lov kuni (`paymentDayOf`):
 *  - birinchi to'lov sanasi yo'q → sotuv kuni;
 *  - birinchi sana — sotuv kunining qisqa oyga qisilgani (kuni sotuv kunidan kichik va oyning oxirgi kuni,
 *    masalan 31.01 dagi sotuvda 28.02 — formalar standart shunday beradi) → sotuv kuni;
 *  - aks holda → birinchi sananing kuni (diler tanlagan kun).
 *
 * i-to'lov (0 dan) = birinchi sana oyi + i, kun = min(to'lov kuni, shu oydagi kunlar soni).
 * Shuning uchun 31.01 dagi sotuv: 28.02, 31.03, 30.04, 31.05 … (28-ga "yopishib" qolmaydi).
 * 0-to'lov har doim birinchi to'lov sanasining o'zi.
 */

/** Oydagi kunlar soni (`month1` 1..12, Grigorian kabisa qoidasi). */
export function daysInMonth(year: number, month1: number): number {
  if (month1 === 2) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  }
  return month1 === 4 || month1 === 6 || month1 === 9 || month1 === 11
    ? 30
    : 31;
}

function ymd(dateStr: string): [number, number, number] {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return [y, m, d];
}

function fmt(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`;
}

/** `dateStr` oyidan `monthsToAdd` oy keyingi oyning `day`-kuni (oy qisqa bo'lsa — oxirgi kuni). */
export function monthDayClamped(
  dateStr: string,
  monthsToAdd: number,
  day: number,
): string {
  const [y, m] = ymd(dateStr);
  const idx = m - 1 + monthsToAdd;
  const ty = y + Math.floor(idx / 12);
  const tm = (((idx % 12) + 12) % 12) + 1;
  return fmt(ty, tm, Math.min(day, daysInMonth(ty, tm)));
}

/** Shartnomaning oylik to'lov kuni (1..31) — yuqoridagi qoida bo'yicha. */
export function paymentDayOf(
  saleDate: string,
  firstDueDate?: string | null,
): number {
  const saleDay = ymd(saleDate)[2];
  if (!firstDueDate) return saleDay;
  const [fy, fm, fd] = ymd(firstDueDate);
  if (fd < saleDay && fd === daysInMonth(fy, fm)) return saleDay;
  return fd;
}

/** Birinchi to'lov sanasi: berilgani yoki sotuvdan 1 oy keyin (oy oxiriga qisilgan). */
export function firstDueOf(
  saleDate: string,
  firstDueDate?: string | null,
): string {
  if (firstDueDate) return firstDueDate.slice(0, 10);
  return monthDayClamped(saleDate, 1, ymd(saleDate)[2]);
}

/**
 * Teng oylik jadval sanalari (`months` ta). Qo'lda kiritilgan jadval bu yerga kirmaydi —
 * u o'z sanalari bilan ishlatiladi.
 */
export function buildDueDates(
  saleDate: string,
  firstDueDate: string | null | undefined,
  months: number,
): string[] {
  if (!(months > 0)) return [];
  const first = firstDueOf(saleDate, firstDueDate);
  const day = paymentDayOf(saleDate, firstDueDate);
  const out: string[] = [];
  for (let i = 0; i < months; i++) out.push(monthDayClamped(first, i, day));
  return out;
}
