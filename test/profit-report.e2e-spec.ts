/**
 * BL-01: `GET /reports/profit` agregatsiyasi HAQIQIY PostgreSQL ustida.
 * Ma'lumot bitta tranzaksiyada yaratiladi va oxirida orqaga qaytariladi (bazada iz qolmaydi).
 *
 * Ishga tushirish (.env dagi DATABASE_URL, migratsiyalar qo'llangan baza):
 *   E2E_PROFIT_DB=1 npx vitest run --config vitest.e2e.config.ts test/profit-report.e2e-spec.ts
 * E2E_PROFIT_DB berilmasa — o'tkazib yuboriladi.
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { loadProfitReport, type ProfitReport } from '../src/modules/reports/profit-report.js';

const ENABLED = process.env.E2E_PROFIT_DB === '1';
const prisma = ENABLED
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  : (null as unknown as PrismaClient);

afterAll(async () => {
  if (ENABLED) await prisma.$disconnect();
});

class Rollback extends Error {
  constructor(readonly payload: unknown) {
    super('rollback');
  }
}

const d = (s: string) => new Date(`${s}T00:00:00Z`);
let seq = 0;
const phone = () => '+99899' + String(Math.floor(Math.random() * 1e7) + seq++).padStart(7, '0').slice(-7);

/** Fikstura yaratadi, `fn` ni chaqiradi va hammasini orqaga qaytaradi. */
async function withFixture<T>(fn: (tx: Prisma.TransactionClient, ids: { a: string; b: string }) => Promise<T>): Promise<T> {
  try {
    await prisma.$transaction(
      async (tx) => {
        const salon = async (name: string) =>
          (await tx.dealership.create({ data: { name, phone: phone(), passwordHash: 'x' } })).id;
        const a = await salon('BL01 A');
        const b = await salon('BL01 B');

        let n = 0;
        const car = async (dealershipId: string, status: 'STOCK' | 'SOLD', expenses: Array<[string, number]>) => {
          const plate = `01A${String(++n).padStart(3, '0')}BL`;
          const c = await tx.car.create({
            data: { dealershipId, model: 'Cobalt', year: 2020, plate, plateNormalized: plate, status },
          });
          for (const [title, amount] of expenses)
            await tx.carExpense.create({ data: { dealershipId, carId: c.id, date: d('2026-06-01'), title, amount: BigInt(amount) } });
          return c.id;
        };
        const sale = async (
          dealershipId: string,
          carId: string,
          o: { type: 'CASH' | 'PLAN'; date: string; price: number; months?: number; legacy?: boolean; status?: 'ACTIVE' | 'CANCELLED' | 'CLOSED' },
        ) =>
          (
            await tx.sale.create({
              data: {
                dealershipId,
                carId,
                buyerName: 'Mijoz',
                type: o.type,
                saleDate: d(o.date),
                price: BigInt(o.price),
                months: o.months ?? 0,
                isLegacy: o.legacy ?? false,
                status: o.status ?? 'ACTIVE',
              },
            })
          ).id;
        const pay = async (
          dealershipId: string,
          saleId: string,
          o: { date: string; amount: number; kind: 'DOWN' | 'INSTALLMENT' | 'CASH'; contract?: number; voided?: boolean },
        ) =>
          tx.payment.create({
            data: {
              dealershipId,
              saleId,
              date: d(o.date),
              amount: BigInt(o.amount),
              kind: o.kind,
              contractAmount: o.contract === undefined ? null : BigInt(o.contract),
              isVoided: o.voided ?? false,
              receiptNumber: randomUUID().slice(0, 20),
            },
          });
        const overhead = (dealershipId: string, date: string, amount: number) =>
          tx.overhead.create({ data: { dealershipId, date: d(date), category: 'Ijara', amount: BigInt(amount) } });

        // --- A salon ---
        // 1) Formula: 10 000 + 300 + 100 + 50 = 10 450, sotuv 12 000 → foyda 1 550 (naqd).
        const c1 = await car(a, 'SOLD', [
          ['Mashina olingan narxi', 10000],
          ['Ta’mir', 300],
          ['Hujjat rasmiylashtirish', 100],
          ['Yuvish', 50],
        ]);
        const s1 = await sale(a, c1, { type: 'CASH', date: '2026-12-05', price: 12000 });
        await pay(a, s1, { date: '2026-12-05', amount: 12000, kind: 'CASH' });
        // 2) Tannarxi noma'lum (olingan narx yo'q) nasiya; to'lovlar: boshlang'ich, kontrakt summali, void.
        const c2 = await car(a, 'SOLD', [['Ta’mir', 200]]);
        const s2 = await sale(a, c2, { type: 'PLAN', date: '2026-12-10', price: 8000, months: 4 });
        await pay(a, s2, { date: '2026-12-10', amount: 2000, kind: 'DOWN' });
        await pay(a, s2, { date: '2026-12-20', amount: 19_000_000, contract: 1500, kind: 'INSTALLMENT' });
        await pay(a, s2, { date: '2026-12-21', amount: 999, kind: 'INSTALLMENT', voided: true });
        // 3) Avvalgi (legacy) — foydaga kirmaydi, tushumi kassaga kiradi.
        const c3 = await car(a, 'SOLD', [['Mashina olingan narxi', 5000]]);
        const s3 = await sale(a, c3, { type: 'PLAN', date: '2026-12-03', price: 7000, months: 6, legacy: true });
        await pay(a, s3, { date: '2026-12-15', amount: 700, kind: 'INSTALLMENT' });
        // 4) Bekor qilingan — hech qayerga kirmaydi.
        const c4 = await car(a, 'STOCK', [['Mashina olingan narxi', 6000]]);
        const s4 = await sale(a, c4, { type: 'CASH', date: '2026-12-07', price: 9000, status: 'CANCELLED' });
        await pay(a, s4, { date: '2026-12-07', amount: 1000, kind: 'CASH' });
        // 5) Davrdan tashqari (noyabr), yopilgan.
        const c5 = await car(a, 'SOLD', [['Mashina olingan narxi', 4000], ['Transport', 100]]);
        await sale(a, c5, { type: 'CASH', date: '2026-11-20', price: 5000, status: 'CLOSED' });
        // 6) Omborda: xarajat 400 (+ olingan narx — hisobga kirmaydi).
        await car(a, 'STOCK', [['Mashina olingan narxi', 3000], ['Ta’mir', 400]]);
        // Umumiy xarajatlar: chegaralar kiradi.
        await overhead(a, '2026-12-01', 500);
        await overhead(a, '2026-12-31', 250);
        await overhead(a, '2026-11-30', 111);
        await overhead(a, '2027-01-01', 999);

        // --- B salon (izolyatsiya): A natijasiga hech narsa qo'shmasligi kerak ---
        const cb = await car(b, 'SOLD', [['Mashina olingan narxi', 1]]);
        const sb = await sale(b, cb, { type: 'CASH', date: '2026-12-05', price: 99999 });
        await pay(b, sb, { date: '2026-12-05', amount: 99999, kind: 'CASH' });
        await overhead(b, '2026-12-10', 77777);
        // B salon yozuvi A mashinasiga bog'langan xarajat (noto'g'ri ma'lumot) ham A ga kirmasin.
        await tx.carExpense.create({ data: { dealershipId: b, carId: c1, date: d('2026-12-01'), title: 'Ta’mir', amount: 55555n } });

        throw new Rollback(await fn(tx, { a, b }));
      },
      { timeout: 60_000, maxWait: 20_000 },
    );
  } catch (e) {
    if (e instanceof Rollback) return e.payload as T;
    throw e;
  }
  throw new Error('unreachable');
}

describe.skipIf(!ENABLED)('BL-01: /reports/profit — haqiqiy PostgreSQL', () => {
  it('dekabr: formula, nomaʼlum, legacy, bekor qilingan, umumiy xarajat, kassa, izolyatsiya', async () => {
    const r = await withFixture((tx, { a }) => loadProfitReport(tx as any, a, { from: '2026-12-01', to: '2026-12-31' }));
    expect(r).toMatchObject<Partial<ProfitReport>>({
      from: '2026-12-01',
      to: '2026-12-31',
      sales_count: 2,
      known_count: 1,
      unknown_count: 1,
      revenue: 20000,
      known_revenue: 12000,
      purchase: 10000,
      car_expenses: 450,
      cost: 10450,
      gross_profit: 1550,
      overheads: 750,
      overheads_count: 2,
      expenses_total: 1200,
      net_profit: 800,
      legacy_count: 1,
    });
    expect(r.cash).toEqual({
      received: 16200,
      payments_count: 4,
      cash_sales: { received: 12000, payments_count: 1, sold_count: 1 },
      plan_sales: { received: 4200, payments_count: 3, sold_count: 2 },
    });
    expect(r.stock_expenses).toEqual({ amount: 400, cars_count: 1 });
    expect(r.by_month.map((m) => m.month)).toEqual(['2026-12']);
  });

  it('butun davr: oylar boʻyicha', async () => {
    const r = await withFixture((tx, { a }) => loadProfitReport(tx as any, a, {}));
    expect(r).toMatchObject({
      sales_count: 3,
      known_count: 2,
      revenue: 25000,
      known_revenue: 17000,
      purchase: 14000,
      car_expenses: 550,
      gross_profit: 2450,
      overheads: 1860,
      net_profit: 590,
      legacy_count: 1,
    });
    expect(r.by_month.map((m) => [m.month, m.gross_profit, m.overheads, m.net_profit])).toEqual([
      ['2026-11', 900, 111, 789],
      ['2026-12', 1550, 750, 800],
      ['2027-01', 0, 999, -999],
    ]);
  });

  it('B salon faqat oʻz maʼlumotini koʻradi', async () => {
    const r = await withFixture((tx, { b }) => loadProfitReport(tx as any, b, { from: '2026-12-01', to: '2026-12-31' }));
    expect(r).toMatchObject({ sales_count: 1, known_revenue: 99999, purchase: 1, car_expenses: 0, gross_profit: 99998, overheads: 77777, legacy_count: 0 });
    expect(r.cash.received).toBe(99999);
    expect(r.stock_expenses).toEqual({ amount: 0, cars_count: 0 });
  });
});
