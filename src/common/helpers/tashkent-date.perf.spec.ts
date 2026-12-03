import { describe, expect, it } from 'vitest';
import { addMonthsClamped, formatDateString } from './tashkent-date.helper.js';

/** P-12 dan oldingi `addMonthsClamped` — tez yo'l natijasi shu bilan aynan teng bo'lishi shart. */
function addMonthsClampedReference(dateStr: string, monthsToAdd: number): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const targetMonthIndex = m - 1 + monthsToAdd;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);
  return `${String(targetYear)}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

describe('P-12: sana yordamchilarining tez yo‘li eski natijani o‘zgartirmaydi', () => {
  it('addMonthsClamped: 1899–2101 yillarning har kuni × −30..+60 oy (kabisa, oy oxiri)', () => {
    let checked = 0;
    const diffs: string[] = [];
    for (let t = Date.UTC(1899, 0, 1); t <= Date.UTC(2101, 11, 31); t += 864e5 * 3) {
      const base = new Date(t).toISOString().slice(0, 10);
      for (let k = -30; k <= 60; k += 7) {
        if (addMonthsClamped(base, k) !== addMonthsClampedReference(base, k)) {
          diffs.push(`${base}+${k}`);
        }
        checked++;
      }
    }
    expect(diffs).toEqual([]);
    // Oy oxirlari va kabisa kunlari alohida, barcha siljishlar bilan.
    for (const base of ['2024-01-31', '2024-02-29', '2023-03-31', '2100-01-31', '2000-01-30', '1900-02-28']) {
      for (let k = -40; k <= 120; k++) {
        expect(addMonthsClamped(base, k)).toBe(addMonthsClampedReference(base, k));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(300_000);
  });

  it('addMonthsClamped: g‘ayrioddiy kirishlar (vaqt qismi, yaroqsiz, kasr) — eski xatti-harakat', () => {
    const cases: Array<[string, number]> = [
      ['2026-12-02T10:00:00.000Z', 1],
      ['2026-00-15', 1],
      ['2026-13-40', 2],
      ['0050-05-31', 1],
      ['9999-12-31', 1],
      ['', 1],
      ['abc', 1],
      ['2026-1-5', 1],
      ['2026-01-31', 1.5],
    ];
    for (const [s, k] of cases) {
      expect(addMonthsClamped(s, k)).toBe(addMonthsClampedReference(s, k));
    }
  });

  it('formatDateString(Date) = toISOString().slice(0, 10)', () => {
    const diffs: number[] = [];
    for (let t = Date.UTC(1970, 0, 1); t < Date.UTC(2100, 0, 1); t += 864e5 + 3_600_007) {
      const d = new Date(t);
      if (formatDateString(d) !== d.toISOString().slice(0, 10)) diffs.push(t);
    }
    expect(diffs).toEqual([]);
    for (const d of [new Date(Date.UTC(999, 0, 1)), new Date(Date.UTC(10000, 0, 1)), new Date('2026-12-02T23:59:59.999Z')]) {
      expect(formatDateString(d)).toBe(d.toISOString().slice(0, 10));
    }
    expect(() => formatDateString(new Date('x'))).toThrow(RangeError);
  });
});
