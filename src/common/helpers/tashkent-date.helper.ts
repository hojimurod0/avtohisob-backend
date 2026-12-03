/**
 * Asia/Tashkent (UTC+5) Date Helper
 */

export function getTashkentToday(): string {
  const now = new Date();
  // UTC+5 offset in minutes = 300
  const tashkentTime = new Date(
    now.getTime() + (300 + now.getTimezoneOffset()) * 60 * 1000,
  );

  const y = tashkentTime.getFullYear();
  const m = String(tashkentTime.getMonth() + 1).padStart(2, '0');
  const d = String(tashkentTime.getDate()).padStart(2, '0');

  return `${y}-${m}-${d}`;
}

export function formatDateString(
  date: Date | string | null | undefined,
): string {
  if (!date) return '';

  if (typeof date === 'string') {
    return date.slice(0, 10);
  }

  // P-12: hisobotlarda minglab marta chaqiriladi — `toISOString()` o'rniga UTC qismlardan
  // (natija aynan bir xil; 1000–9999 yillardan tashqari va yaroqsiz sana — eski yo'l).
  const y = date.getUTCFullYear();
  if (y >= 1000 && y <= 9999) {
    const m = date.getUTCMonth() + 1;
    const d = date.getUTCDate();
    return `${y}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`;
  }
  return date.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD…` ko'rinishidagi satrning raqamlarini tez o'qish; mos kelmasa `null`. */
function parseYmd(dateStr: string): [number, number, number] | null {
  if (dateStr.length < 10 || dateStr[4] !== '-' || dateStr[7] !== '-') return null;
  let y = 0;
  for (let i = 0; i < 4; i++) {
    const c = dateStr.charCodeAt(i) - 48;
    if (c < 0 || c > 9) return null;
    y = y * 10 + c;
  }
  const m1 = dateStr.charCodeAt(5) - 48;
  const m2 = dateStr.charCodeAt(6) - 48;
  const d1 = dateStr.charCodeAt(8) - 48;
  const d2 = dateStr.charCodeAt(9) - 48;
  if (
    m1 < 0 || m1 > 9 || m2 < 0 || m2 > 9 ||
    d1 < 0 || d1 > 9 || d2 < 0 || d2 > 9
  ) {
    return null;
  }
  return [y, m1 * 10 + m2, d1 * 10 + d2];
}

/** Oydagi kunlar soni (`month0` 0..11, Grigorian kabisa qoidasi — `Date.UTC(y, m+1, 0)` bilan bir xil). */
function daysInMonth(year: number, month0: number): number {
  if (month0 === 1) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  }
  return month0 === 3 || month0 === 5 || month0 === 8 || month0 === 10 ? 30 : 31;
}

export function parseDateString(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

/**
 * Add months with month-end clipping:
 * e.g., Jan 31 + 1 month -> Feb 28 (or Feb 29 in leap year)
 */
export function addMonthsClamped(dateStr: string, monthsToAdd: number): string {
  // P-12: tez yo'l (split/map/new Date siz) — natija eski hisob bilan aynan bir xil.
  const ymd = Number.isInteger(monthsToAdd) ? parseYmd(dateStr) : null;
  if (ymd && ymd[0] >= 100) {
    const [y0, m0, d0] = ymd;
    const idx = m0 - 1 + monthsToAdd;
    const ty = y0 + Math.floor(idx / 12);
    const tm = ((idx % 12) + 12) % 12;
    if (ty >= 100 && ty <= 9999) {
      const day = Math.min(d0, daysInMonth(ty, tm));
      const mm = tm + 1;
      return `${ty}-${mm < 10 ? '0' : ''}${mm}-${day < 10 ? '0' : ''}${day}`;
    }
  }
  return addMonthsClampedSlow(dateStr, monthsToAdd);
}

function addMonthsClampedSlow(dateStr: string, monthsToAdd: number): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const targetMonthIndex = m - 1 + monthsToAdd;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12; // 0..11

  // Days in target month
  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);

  const yStr = String(targetYear);
  const mStr = String(targetMonth + 1).padStart(2, '0');
  const dStr = String(clampedDay).padStart(2, '0');

  return `${yStr}-${mStr}-${dStr}`;
}

/**
 * Difference in whole calendar days: dateA - dateB
 */
export function diffInDays(dateA: string, dateB: string): number {
  const [y1, m1, d1] = dateA.slice(0, 10).split('-').map(Number);
  const [y2, m2, d2] = dateB.slice(0, 10).split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);

  return Math.floor((utc1 - utc2) / (1000 * 60 * 60 * 24));
}

/**
 * Returns Tashkent current hour, minute and formatted "HH:mm"
 */
export function getTashkentTime(): {
  hours: number;
  minutes: number;
  timeStr: string;
} {
  const now = new Date();
  const tashkentTime = new Date(
    now.getTime() + (300 + now.getTimezoneOffset()) * 60 * 1000,
  );
  const hours = tashkentTime.getHours();
  const minutes = tashkentTime.getMinutes();
  const timeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

  return { hours, minutes, timeStr };
}

/**
 * Returns [startOfMonthDate, endOfMonthDate] Date objects for a given "YYYY-MM" prefix
 * Clamped properly to the exact last day of the month (28/29/30/31)
 */
export function getMonthBounds(monthPrefix: string): [Date, Date] {
  const [yearStr, monthStr] = monthPrefix.split('-');
  const y = Number(yearStr);
  const m = Number(monthStr); // 1..12
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m - 1, daysInMonth, 23, 59, 59, 999));

  return [start, end];
}

/**
 * Formats "YYYY-MM-DD" or Date to "DD.MM.YYYY" for human display in receipts and reports
 */
export function formatDateDisplay(
  date: Date | string | null | undefined,
): string {
  const str = formatDateString(date);
  if (!str) return '';
  const [y, m, d] = str.split('-');
  return `${d}.${m}.${y}`;
}

/**
 * Checks if a given due date is today
 */
export function isDateDueToday(
  dateStr: string | null | undefined,
  todayStr?: string,
): boolean {
  if (!dateStr) return false;
  const today = todayStr || getTashkentToday();
  return dateStr.slice(0, 10) === today;
}

/**
 * Checks if a given due date is before today (overdue)
 */
export function isDateOverdue(
  dateStr: string | null | undefined,
  todayStr?: string,
): boolean {
  if (!dateStr) return false;
  const today = todayStr || getTashkentToday();
  return dateStr.slice(0, 10) < today;
}
