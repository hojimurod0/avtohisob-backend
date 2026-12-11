import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildDueDates, paymentDayOf } from '../helpers/due-dates.js';
import { SaleSummaryService } from './sale-summary.service.js';

/**
 * Umumiy nasiya jadvali (O-7 to'lov kuni, M-2 boshlang'ich kamomadi). Aynan shu jadval vebda
 * (`frontend/src/__tests__/nasiyaCases.test.ts`) va mobilda (`test/domain/nasiya_cases_test.dart`) ham tekshiriladi.
 */
const FIXTURE = fileURLToPath(
  new URL('../../../test/fixtures/nasiya-cases.json', import.meta.url),
);
const raw = readFileSync(FIXTURE, 'utf8');

type DueCase = {
  name: string;
  saleDate: string;
  firstDueDate: string | null;
  months: number;
  paymentDay: number;
  expected: string[];
};
type SummaryCase = {
  name: string;
  sale: {
    type: string;
    saleDate: string;
    firstDueDate: string | null;
    price: number;
    downPayment: number;
    actualDownPayment: number | null;
    months: number;
  };
  payments: Array<{ kind: string; amount: number; date: string }>;
  today: string;
  expected: {
    total: number;
    paid: number;
    remaining: number;
    overdueAmount: number;
    overdueDays: number;
    isOverdue: boolean;
    downPaymentLeft: number;
    paidMonths: number;
    nextDueDate: string | null;
    states: string[];
  };
  allocate?: {
    amount: number;
    expected: Array<{
      kind: 'month' | 'down';
      number?: number;
      amount: number;
      isOverdue: boolean;
    }>;
  };
};

const table = JSON.parse(raw) as {
  dueDates: DueCase[];
  summaries: SummaryCase[];
};
const service = new SaleSummaryService();

describe('Umumiy nasiya jadvali — to‘lov sanalari (O-7)', () => {
  it.each(table.dueDates.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    expect(paymentDayOf(c.saleDate, c.firstDueDate)).toBe(c.paymentDay);
    expect(buildDueDates(c.saleDate, c.firstDueDate, c.months)).toEqual(
      c.expected,
    );
    expect(
      service.buildScheduleDates(c.saleDate, c.firstDueDate, c.months),
    ).toEqual(c.expected);
  });
});

describe('Umumiy nasiya jadvali — qarz holati (M-2)', () => {
  it.each(table.summaries.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const sale = { ...c.sale };
    const payments = c.payments.map((p) => ({ ...p, isVoided: false }));
    const s = service.calculateSaleSummary(sale, payments, c.today);
    const e = c.expected;

    expect({
      total: s.total,
      paid: s.paid,
      remaining: s.remaining,
      overdueAmount: s.overdue_amount,
      overdueDays: s.overdue_days,
      isOverdue: s.is_overdue,
      downPaymentLeft: s.down_payment_left,
      paidMonths: s.paid_months,
      nextDueDate: s.next?.due_date ?? null,
      states: s.schedule.map((it) => it.state),
    }).toEqual(e);

    if (c.allocate) {
      const got = service
        .previewPaymentAllocation(sale, payments, c.allocate.amount, c.today)
        .map((a) => {
          const m = /(\d+)-oy/.exec(a.label);
          return m
            ? {
                kind: 'month',
                number: Number(m[1]),
                amount: a.amount,
                isOverdue: a.is_overdue,
              }
            : { kind: 'down', amount: a.amount, isOverdue: a.is_overdue };
        });
      expect(got).toEqual(c.allocate.expected);
    }
  });
});

describe('Umumiy jadval nusxalari bir xil (yonma-yon repolar bo‘lsa)', () => {
  const copies = [
    '../../../../frontend/src/__tests__/fixtures/nasiya-cases.json',
    '../../../../test/fixtures/nasiya_cases.json',
  ].map((rel) => fileURLToPath(new URL(rel, import.meta.url)));

  it.each(copies)('%s', (path) => {
    if (!existsSync(path)) return; // CI'da faqat backend repo bo'ladi
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(JSON.parse(raw));
  });
});
