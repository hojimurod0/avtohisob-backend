import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  assembleProfitReport,
  loadProfitReport,
  type ProfitRows,
} from './profit-report.js';
import { ProfitQueryDto } from './dto/profit-query.dto.js';
import { ReportsController } from './reports.controller.js';
import { OWNER_ONLY_KEY } from '../../common/decorators/staff-access.decorator.js';

const empty = (): ProfitRows => ({ sales: [], overheads: [], cash: [], sold: [], stock: [] });

const salesRow = (o: Partial<ProfitRows['sales'][number]> & { month: string }) => ({
  sales_count: 0,
  known_count: 0,
  legacy_count: 0,
  revenue: 0n,
  known_revenue: 0n,
  purchase: 0n,
  car_expenses: 0n,
  ...o,
});

describe('BL-01: assembleProfitReport (formula va qoidalar)', () => {
  it('formula: 10 000 + 300 + 100 + 50 = 10 450 tannarx, sotuv 12 000 → foyda 1 550', () => {
    const r = assembleProfitReport(
      { from: '2026-12-01', to: '2026-12-31' },
      {
        ...empty(),
        sales: [
          salesRow({
            month: '2026-12',
            sales_count: 1,
            known_count: 1,
            revenue: 12000n,
            known_revenue: 12000n,
            purchase: 10000n,
            car_expenses: 450n, // 300 + 100 + 50
          }),
        ],
      },
    );
    expect(r.cost).toBe(10450);
    expect(r.gross_profit).toBe(1550);
    expect(r.net_profit).toBe(1550);
    expect(r.expenses_total).toBe(450);
    expect(r.unknown_count).toBe(0);
    expect(r.from).toBe('2026-12-01');
    expect(r.to).toBe('2026-12-31');
    expect(r.currency).toBe('USD');
    expect(r.by_month).toHaveLength(1);
    expect(r.by_month[0]).toMatchObject({ month: '2026-12', cost: 10450, gross_profit: 1550 });
  });

  it('umumiy xarajatlar sof foydadan ayriladi; xarajatlar plitkasi = mashina + umumiy', () => {
    const r = assembleProfitReport(
      {},
      {
        ...empty(),
        sales: [
          salesRow({ month: '2026-11', sales_count: 1, known_count: 1, revenue: 12000n, known_revenue: 12000n, purchase: 10000n, car_expenses: 450n }),
        ],
        overheads: [
          { month: '2026-11', amount: 700n, count: 2 },
          { month: '2026-12', amount: 300n, count: 1 },
        ],
      },
    );
    expect(r.overheads).toBe(1000);
    expect(r.overheads_count).toBe(3);
    expect(r.net_profit).toBe(1550 - 1000);
    expect(r.expenses_total).toBe(450 + 1000);
    expect(r.from).toBeNull();
    expect(r.by_month.map((m) => [m.month, m.net_profit])).toEqual([
      ['2026-11', 850],
      ['2026-12', -300],
    ]);
  });

  it('tannarxi nomaʼlum sotuv: revenue ga kiradi, foydaga kirmaydi', () => {
    const r = assembleProfitReport(
      {},
      {
        ...empty(),
        sales: [
          salesRow({ month: '2026-12', sales_count: 2, known_count: 1, revenue: 20000n, known_revenue: 12000n, purchase: 10000n, car_expenses: 450n }),
        ],
      },
    );
    expect(r.unknown_count).toBe(1);
    expect(r.revenue).toBe(20000);
    expect(r.known_revenue).toBe(12000);
    expect(r.gross_profit).toBe(1550);
  });

  it('faqat avvalgi sotuvi bor oy: legacy_count ga, by_month ga kirmaydi', () => {
    const r = assembleProfitReport(
      {},
      { ...empty(), sales: [salesRow({ month: '2024-05', legacy_count: 2 })] },
    );
    expect(r.legacy_count).toBe(2);
    expect(r.sales_count).toBe(0);
    expect(r.by_month).toEqual([]);
  });

  it('kassa: naqdga oʻxshash va nasiya alohida; oylar boʻyicha ham', () => {
    const r = assembleProfitReport(
      {},
      {
        ...empty(),
        cash: [
          { month: '2026-11', cash_like: true, received: 12000n, payments_count: 1 },
          { month: '2026-12', cash_like: false, received: 800n, payments_count: 2 },
          { month: '2026-12', cash_like: true, received: 5000n, payments_count: 1 },
        ],
        sold: [
          { month: '2026-11', cash_like: true, sold_count: 1 },
          { month: '2026-12', cash_like: false, sold_count: 3 },
        ],
        stock: [{ amount: 900n, cars_count: 2 }],
      },
    );
    expect(r.cash).toEqual({
      received: 17800,
      payments_count: 4,
      refunded: 0,
      refunds_count: 0,
      cash_sales: { received: 17000, refunded: 0, payments_count: 2, sold_count: 1 },
      plan_sales: { received: 800, refunded: 0, payments_count: 2, sold_count: 3 },
    });
    expect(r.by_month.find((m) => m.month === '2026-12')).toMatchObject({ cash_received: 5000, plan_received: 800 });
    expect(r.stock_expenses).toEqual({ amount: 900, cars_count: 2 });
  });
});

/** `$queryRaw` tagged-template chaqiruvini yig'ilgan SQL ga aylantiradi. */
function captureDb(results: unknown[][]) {
  const calls: Prisma.Sql[] = [];
  const db = {
    $queryRaw: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      calls.push(Prisma.sql(strings, ...(values as Prisma.Sql[])));
      return Promise.resolve(results[calls.length - 1] ?? []);
    }),
  };
  return { db: db as any, calls };
}

describe('BL-01: loadProfitReport SQL (salon izolyatsiyasi, bekor qilingan, legacy, davr)', () => {
  it('har so‘rov faqat shu salon; bekor qilinganlar chiqariladi; davr parametrlari', async () => {
    const { db, calls } = captureDb([]);
    await loadProfitReport(db, 'D-1', { from: '2026-12-01', to: '2026-12-31' });
    expect(calls).toHaveLength(6);
    for (const c of calls) {
      expect(c.values).toContain('D-1');
      expect(c.values).not.toContain('D-2');
    }
    const [sales, overheads, cash, sold] = calls;
    // sotuvlar: salon sharti sotuv, xarajat va mashina jadvallarida
    expect(sales.sql).toMatch(/s\.dealership_id = \?/);
    expect(sales.sql).toMatch(/e\.dealership_id = \?/);
    expect(sales.sql).toMatch(/car\.dealership_id = \?/);
    expect(sales.sql).toContain(`s.status <> 'CANCELLED'`);
    expect(sales.sql).toContain('NOT is_legacy');
    expect(sales.sql).toContain('s.sale_date >= ?::date');
    expect(sales.sql).toContain('s.sale_date <= ?::date');
    expect(sales.values).toEqual(expect.arrayContaining(['2026-12-01', '2026-12-31', 'mashina olingan narxi']));
    expect(overheads.sql).toContain('o.date >= ?::date');
    expect(cash.sql).toContain('p.is_voided = false');
    // M-1: bekor qilingan sotuv to'lovlari kassada qoladi (eski bekor qilishda ular void).
    expect(cash.sql).not.toContain(`s.status <> 'CANCELLED'`);
    expect(cash.sql).toMatch(/s\.dealership_id = \?/);
    expect(sold.sql).toContain(`s.status <> 'CANCELLED'`);
    const refunds = calls[5];
    expect(refunds.sql).toContain(`s.status = 'CANCELLED'`);
    expect(refunds.sql).toContain('s.refund_amount IS NOT NULL');
    expect(refunds.sql).toContain('s.refund_date >= ?::date');
    expect(refunds.sql).toContain('p.is_voided = false');
  });

  it('davr berilmasa — sana sharti yo‘q (butun davr), bo‘sh satr ham', async () => {
    const { db, calls } = captureDb([]);
    const r = await loadProfitReport(db, 'D-1', { from: '', to: '' });
    expect(calls[0].sql).not.toContain('sale_date >=');
    expect(calls[0].sql).not.toContain('sale_date <=');
    expect(r.from).toBeNull();
    expect(r.to).toBeNull();
    expect(r.net_profit).toBe(0);
    expect(r.by_month).toEqual([]);
  });
});

describe('BL-01: ProfitQueryDto validatsiyasi', () => {
  const errs = async (q: Record<string, string>) =>
    (await validate(plainToInstance(ProfitQueryDto, q))).map((e) => e.property);

  it('to‘g‘ri va bo‘sh qiymatlar o‘tadi', async () => {
    expect(await errs({ from: '2026-12-01', to: '2026-12-31' })).toEqual([]);
    expect(await errs({ from: '2026-12-01', to: '2026-12-01' })).toEqual([]);
    expect(await errs({})).toEqual([]);
    expect(await errs({ from: '', to: '' })).toEqual([]);
    expect(await errs({ from: '2026-12-01' })).toEqual([]);
  });

  it('noto‘g‘ri format va from > to — 400', async () => {
    expect(await errs({ from: '2026-13-01' })).toEqual(['from']);
    expect(await errs({ to: '2026-02-30' })).toEqual(['to']);
    expect(await errs({ from: '01.12.2026' })).toEqual(['from']);
    expect(await errs({ from: '2026-12-31', to: '2026-12-01' })).toEqual(['from']);
  });
});

describe('BL-01: faqat egasi', () => {
  it('GET /reports/profit — OwnerOnly', () => {
    const reflector = new Reflector();
    expect(
      reflector.getAllAndOverride<boolean>(OWNER_ONLY_KEY, [
        ReportsController.prototype.getProfitReport,
        ReportsController,
      ]),
    ).toBe(true);
  });
});

describe('M-1: bekor qilingan sotuv — qaytarilgan kassadan chiqim, ushlab qolingan daromad', () => {
  // Audit misoli: iyulda $12 000 nasiya, jami to'langan $8 000 (iyul $4 000, avg–noy $1 000 dan),
  // 10.12 da bekor: $6 500 qaytarildi, $1 500 ushlab qolindi.
  const rows = (): ProfitRows => ({
    ...empty(),
    cash: [
      { month: '2026-07', cash_like: false, received: 4000n, payments_count: 1 },
      { month: '2026-08', cash_like: false, received: 1000n, payments_count: 1 },
      { month: '2026-09', cash_like: false, received: 1000n, payments_count: 1 },
      { month: '2026-10', cash_like: false, received: 1000n, payments_count: 1 },
      { month: '2026-11', cash_like: false, received: 1000n, payments_count: 1 },
    ],
    refunds: [
      { month: '2026-12', cash_like: false, refunded: 6500n, refunds_count: 1, kept: 1500n, cancel_count: 1 },
    ],
  });

  it('o‘tgan oylar kassasi o‘zgarmaydi; dekabrda −6 500; jami kassa = ushlab qolingan', () => {
    const r = assembleProfitReport({}, rows());
    const m = (k: string) => r.by_month.find((x) => x.month === k)!;
    expect(m('2026-07').plan_received).toBe(4000);
    expect(m('2026-11').plan_received).toBe(1000);
    expect(m('2026-12')).toMatchObject({ plan_received: -6500, refunded: 6500, cancel_kept: 1500 });
    expect(r.cash.received).toBe(1500);
    expect(r.cash.refunded).toBe(6500);
    expect(r.cash.refunds_count).toBe(1);
    expect(r.cash.plan_sales).toMatchObject({ received: 1500, refunded: 6500 });
  });

  it('ushlab qolingan sof foydaga qo‘shiladi (bekor qilingan oyda), sotuv foydasiga emas', () => {
    const r = assembleProfitReport({}, rows());
    expect(r.cancel_kept).toBe(1500);
    expect(r.cancel_count).toBe(1);
    expect(r.gross_profit).toBe(0);
    expect(r.sales_count).toBe(0);
    expect(r.net_profit).toBe(1500);
    expect(r.by_month.find((x) => x.month === '2026-12')!.net_profit).toBe(1500);
  });

  it('hammasi qaytarilsa — ushlab qolingan 0, jami kassa 0', () => {
    const r = assembleProfitReport({}, {
      ...rows(),
      refunds: [{ month: '2026-12', cash_like: false, refunded: 8000n, refunds_count: 1, kept: 0n, cancel_count: 1 }],
    });
    expect(r.cash.received).toBe(0);
    expect(r.net_profit).toBe(0);
  });
});
