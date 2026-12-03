import { describe, it, expect, vi } from 'vitest';
import { SaleSummaryService } from './sale-summary.service.js';
import {
  loadPaymentTotals,
  loadSalesWithPaymentTotals,
} from './sale-summary.loader.js';
import type {
  MinimalPaymentInput,
  MinimalSaleInput,
} from './sale-summary.types.js';

/** Deterministik tasodifiy sonlar (LCG) — test har safar bir xil. */
function rng(seed: number) {
  let x = seed >>> 0;
  return (n: number) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x % n;
  };
}

const KINDS = ['DOWN', 'INSTALLMENT', 'CASH'] as const;

/** SQL dagi `SUM(COALESCE(contract_amount, amount)) … WHERE is_voided = false GROUP BY kind` ning JS nusxasi. */
function aggregateLikeSql(payments: MinimalPaymentInput[]) {
  const sums = new Map<string, bigint>();
  for (const p of payments) {
    if (p.isVoided) continue;
    const v = BigInt(p.contractAmount ?? p.amount);
    sums.set(String(p.kind), (sums.get(String(p.kind)) ?? 0n) + v);
  }
  return [...sums].map(([kind, total]) => ({ kind, amount: total }));
}

function randomCase(r: (n: number) => number) {
  const isPlan = r(4) !== 0;
  const price = 5000 + r(20000);
  const downPayment = isPlan ? Math.floor((price * (10 + r(50))) / 100) : price;
  const months = isPlan ? 1 + r(24) : 0;
  const saleDay = 1 + r(27);
  const saleDate = `202${4 + r(3)}-${String(1 + r(12)).padStart(2, '0')}-${String(saleDay).padStart(2, '0')}`;
  const custom = isPlan && r(4) === 0;
  const sale: MinimalSaleInput = {
    type: isPlan ? 'PLAN' : 'CASH',
    saleDate: new Date(saleDate + 'T00:00:00Z'),
    price: BigInt(price),
    downPayment: BigInt(downPayment),
    actualDownPayment:
      isPlan && r(3) === 0 ? BigInt(Math.max(0, downPayment - r(800))) : null,
    months,
    firstDueDate:
      isPlan && r(2) === 0
        ? new Date(Date.UTC(2024 + r(3), r(12), 1 + r(28)))
        : null,
    schedules: custom
      ? Array.from({ length: months }, (_, i) => ({
          number: i + 1,
          dueDate: new Date(
            Date.UTC(2025, r(12), 1 + r(27)) + i * 31 * 864e5,
          ),
          amount: BigInt(100 + r(2000)),
        }))
      : [],
  };
  const payments: MinimalPaymentInput[] = Array.from(
    { length: r(30) },
    () => {
      const amount = 1 + r(3000);
      const hasContract = r(3) === 0;
      return {
        kind: isPlan ? KINDS[r(2)] : 'CASH',
        amount: BigInt(hasContract ? amount * 12800 : amount),
        contractAmount: hasContract ? BigInt(r(10) === 0 ? 0 : amount) : null,
        isVoided: r(8) === 0,
      };
    },
  );
  return { sale, payments };
}

describe("P-1: to'lovlarni SQL'da jamlash summary natijasini o'zgartirmaydi", () => {
  const service = new SaleSummaryService();

  it("2 000 tasodifiy sotuv: har to'lov bilan va (tur bo'yicha) yig'indi bilan summary bir xil", () => {
    const r = rng(20261202);
    const todays = ['2025-06-15', '2026-12-02', '2027-03-31'];
    for (let i = 0; i < 2000; i++) {
      const { sale, payments } = randomCase(r);
      const today = todays[i % todays.length];
      const full = service.calculateSaleSummary(sale, payments, today);
      const agg = service.calculateSaleSummary(
        sale,
        aggregateLikeSql(payments),
        today,
      );
      expect(agg).toEqual(full);
    }
  });

  it("loadPaymentTotals: qatorlarni sotuv bo'yicha guruhlaydi, oxirgi sanani oladi", async () => {
    const queryRaw = vi.fn().mockResolvedValue([
      { sale_id: 's1', kind: 'DOWN', total: 300n, last_date: new Date('2026-01-01') },
      { sale_id: 's1', kind: 'INSTALLMENT', total: 900n, last_date: new Date('2026-05-10') },
      { sale_id: 's2', kind: 'CASH', total: 5000n, last_date: new Date('2026-02-02') },
    ]);
    const map = await loadPaymentTotals(
      { $queryRaw: queryRaw } as never,
      'D1',
      ['ACTIVE'],
    );
    expect(map.get('s1')).toEqual({
      payments: [
        { kind: 'DOWN', amount: 300n },
        { kind: 'INSTALLMENT', amount: 900n },
      ],
      lastDate: new Date('2026-05-10'),
    });
    expect(map.get('s2')?.lastDate).toEqual(new Date('2026-02-02'));
    expect(map.has('s3')).toBe(false);
    // dealershipId so'rovga parametr sifatida (SQL matniga emas) beriladi
    const [strings, ...params] = queryRaw.mock.calls[0];
    expect(strings.join('?')).toContain('p.dealership_id =');
    expect(params).toContain('D1');
  });

  it("loadSalesWithPaymentTotals: to'lovi yo'q sotuvga bo'sh yig'indi, so'rovlar salon bilan cheklangan", async () => {
    const saleRow = (id: string) => ({
      id,
      buyer_name: 'X ' + id,
      buyer_phone: '+998901112233',
      type: 'PLAN',
      sale_date: new Date('2026-01-10'),
      price: 1000n,
      down_payment: 200n,
      actual_down_payment: null,
      months: 2,
      first_due_date: null,
      monthly_payment: 400n,
      last_payment: 400n,
      financed: 800n,
      car_model: 'Cobalt',
      car_plate: '01A123BC',
    });
    const queryRaw = vi.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('FROM "payments"')) {
        return [{ sale_id: 's1', kind: 'CASH', total: 10n, last_date: new Date('2026-01-01') }];
      }
      if (sql.includes('FROM "sale_schedules"')) {
        return [
          { sale_id: 's9', number: 1, due_date: new Date('2026-02-10'), amount: 300n },
          { sale_id: 's9', number: 2, due_date: new Date('2026-03-10'), amount: 500n },
        ];
      }
      return [saleRow('s1'), saleRow('s9')];
    });
    const rows = await loadSalesWithPaymentTotals(
      { $queryRaw: queryRaw } as never,
      'D1',
      ['ACTIVE', 'CLOSED'],
    );
    // 3 ta so'rov (sotuvlar, jadval, to'lovlar) — har biri salon id si bilan, parametr sifatida.
    expect(queryRaw).toHaveBeenCalledTimes(3);
    for (const [strings, ...params] of queryRaw.mock.calls as unknown as [TemplateStringsArray, ...unknown[]][]) {
      expect(strings.join('?')).toContain('s.dealership_id =');
      expect(params).toContain('D1');
    }
    expect(rows.map((r) => r.sale.id)).toEqual(['s1', 's9']);
    expect(rows[0].sale).toMatchObject({
      buyerName: 'X s1',
      type: 'PLAN',
      price: 1000n,
      car: { model: 'Cobalt', plate: '01A123BC' },
      schedules: [],
    });
    expect(rows[1].sale.schedules).toEqual([
      { number: 1, dueDate: new Date('2026-02-10'), amount: 300n },
      { number: 2, dueDate: new Date('2026-03-10'), amount: 500n },
    ]);
    expect(rows[0].totals.payments).toEqual([{ kind: 'CASH', amount: 10n }]);
    expect(rows[1].totals).toEqual({ payments: [], lastDate: null });
  });
});
