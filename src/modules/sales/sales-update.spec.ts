import { describe, expect, it, vi } from 'vitest';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import type { Payment, SaleSchedule } from '@prisma/client';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { UpdateSaleDto } from './dto/update-sale.dto.js';
import {
  planSaleUpdate,
  updateSale,
  type EditableSale,
} from './sales-update.js';

const summary = new SaleSummaryService();
const TODAY = '2026-12-10';
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function pay(
  id: string,
  kind: 'DOWN' | 'INSTALLMENT' | 'CASH',
  amount: number,
  extra: Partial<Payment> = {},
): Payment {
  return {
    id,
    dealershipId: 'D1',
    saleId: 'S1',
    date: d('2026-06-01'),
    amount: BigInt(amount),
    kind,
    method: 'CASH',
    note: '',
    currency: 'USD',
    exchangeRate: 1 as never,
    contractAmount: null,
    receiptNumber: `R-${id}`,
    idempotencyKey: null,
    isVoided: false,
    voidReason: '',
    voidedAt: null,
    createdByUserId: null,
    createdByName: null,
    createdAt: d('2026-06-01'),
    ...extra,
  };
}

/** Nasiya: $15 000, boshlang'ich $3 000, 12 oy, 01.07.2026 dan; 6 oy ($6 000) to'langan. */
function planSale(over: Partial<EditableSale> = {}): EditableSale {
  return {
    id: 'S1',
    dealershipId: 'D1',
    carId: 'C1',
    buyerName: 'Ali Valiyev',
    buyerPhone: '+998901234567',
    passportNumber: '',
    passportPinfl: '',
    passportPhoto: '',
    passportPhotoBack: '',
    prevOwnerName: '',
    prevOwnerPhone: '',
    prevOwnerPassport: '',
    prevOwnerPinfl: '',
    type: 'PLAN',
    saleDate: d('2026-06-01'),
    price: 15000n,
    downPayment: 3000n,
    actualDownPayment: null,
    months: 12,
    firstDueDate: d('2026-07-01'),
    ratePercent: 0 as never,
    monthlyPayment: 1000n,
    lastPayment: 1000n,
    financed: 12000n,
    currency: 'USD',
    note: '',
    isLegacy: false,
    status: 'ACTIVE',
    cancelledAt: null,
    createdByUserId: null,
    createdByName: null,
    publicToken: null,
    publicTokenAt: null,
    createdAt: d('2026-06-01'),
    updatedAt: d('2026-06-01'),
    payments: [
      pay('P0', 'DOWN', 3000),
      ...[1, 2, 3, 4, 5, 6].map((n) =>
        pay(`P${n}`, 'INSTALLMENT', 1000, {
          createdAt: d(`2026-${String(6 + n).padStart(2, '0')}-01`),
        }),
      ),
    ],
    schedules: [] as SaleSchedule[],
    ...over,
  } as EditableSale;
}

function cashSale(): EditableSale {
  return planSale({
    type: 'CASH',
    price: 9000n,
    downPayment: 0n,
    months: 0,
    firstDueDate: null,
    monthlyPayment: 0n,
    lastPayment: 0n,
    financed: 0n,
    status: 'CLOSED',
    payments: [pay('PC', 'CASH', 9000)],
  });
}

const plan = (sale: EditableSale, dto: UpdateSaleDto) =>
  planSaleUpdate(summary, sale, dto, TODAY);

describe('PATCH /sales/:id — shartnomani tahrirlash (O-2)', () => {
  describe('qayta hisob', () => {
    it('narx tuzatiladi: to‘lovlar saqlanadi, oylik qayta hisoblanadi, 6 oy to‘langanligicha qoladi', () => {
      const r = plan(planSale(), { price: 13500 });
      expect(r.after).toMatchObject({
        price: 13500,
        financed: 10500,
        monthly_payment: 875,
        last_payment: 875,
      });
      expect(r.before).toMatchObject({ price: 15000, financed: 12000 });
      expect(r.summary.total).toBe(13500);
      expect(r.summary.paid).toBe(9000);
      expect(r.summary.paid_months).toBe(6);
      expect(r.summary.schedule[6]).toMatchObject({ covered: 750, state: 'partial' });
      expect(r.initialPayment).toEqual({ type: 'none' });
      expect(r.data).toMatchObject({ price: 13500n, financed: 10500n, status: 'ACTIVE' });
    });

    it('muddat va birinchi sana o‘zgaradi: jadval yangi sanalardan quriladi', () => {
      const r = plan(planSale(), { months: 6, first_due_date: '2026-08-15' });
      expect(r.summary.schedule).toHaveLength(6);
      expect(r.summary.schedule[0].due_date).toBe('2026-08-15');
      expect(r.summary.schedule[1].due_date).toBe('2026-09-15');
      expect(r.after).toMatchObject({ months: 6, monthly_payment: 2000, first_due_date: '2026-08-15' });
      expect(r.data).toMatchObject({ firstDueDate: d('2026-08-15') });
    });

    it('yangi shartlar to‘langan summaga teng bo‘lsa — shartnoma yopiladi (CLOSED)', () => {
      const r = plan(planSale(), { price: 9000 });
      expect(r.summary.remaining).toBe(0);
      expect(r.after.status).toBe('CLOSED');
      expect(r.data.status).toBe('CLOSED');
    });

    it('yopilgan shartnoma narxi oshirilsa — qayta faol (ACTIVE)', () => {
      const r = plan(planSale({ price: 9000n, financed: 6000n, status: 'CLOSED' }), { price: 10000 });
      expect(r.after.status).toBe('ACTIVE');
      expect(r.summary.remaining).toBe(1000);
    });

    it('amalda olingan boshlang‘ich tuzatilsa — boshlang‘ich to‘lov yozuvi ham tenglashadi', () => {
      const r = plan(planSale(), { actual_down_payment: 2000 });
      expect(r.initialPayment).toEqual({ type: 'update', paymentId: 'P0', amount: 2000, hasContractAmount: false });
      expect(r.summary.paid).toBe(8000);
      expect(r.after).toMatchObject({ actual_down_payment: 2000, initial_payment: 2000 });
      expect(r.before).toMatchObject({ actual_down_payment: null, initial_payment: 3000 });
    });

    it('boshlang‘ich 0 qilinsa — yozuv bekor qilinadi; 0 dan oshirilsa — yangi yozuv', () => {
      expect(plan(planSale(), { down_payment: 0 }).initialPayment).toEqual({ type: 'void', paymentId: 'P0' });
      const noDown = planSale({ downPayment: 0n, payments: [] });
      expect(plan(noDown, { down_payment: 1500 }).initialPayment).toEqual({ type: 'create', kind: 'DOWN', amount: 1500 });
    });

    it('naqd sotuv narxi tuzatilsa — naqd to‘lov yozuvi ham yangi narxga teng', () => {
      const r = plan(cashSale(), { price: 8500 });
      expect(r.initialPayment).toEqual({ type: 'update', paymentId: 'PC', amount: 8500, hasContractAmount: false });
      expect(r.summary.remaining).toBe(0);
      expect(r.after).toMatchObject({ price: 8500, initial_payment: 8500 });
    });

    it('faqat xaridor ismi va telefoni: shartlar va jadvalga tegilmaydi', () => {
      const r = plan(planSale(), { buyer_name: '  Vali Aliyev ', buyer_phone: '' });
      expect(r.after).toEqual({ buyer_name: 'Vali Aliyev', buyer_phone: '' });
      expect(r.data).not.toHaveProperty('price');
      expect(r.schedule).toBeUndefined();
    });

    it('qo‘lda kiritilgan jadval almashtiriladi, bo‘sh ro‘yxat — teng bo‘linishga qaytadi', () => {
      const rows = [
        { due_date: '2026-07-01', amount: 6000 },
        { due_date: '2026-08-01', amount: 6000 },
      ];
      const r = plan(planSale(), { schedule: rows });
      expect(r.schedule).toEqual(rows);
      expect(r.after).toMatchObject({ months: 2, monthly_payment: 6000 });
      expect(r.summary.schedule[0]).toMatchObject({ state: 'paid' });

      const custom = planSale({
        months: 2,
        schedules: rows.map((x, i) => ({ id: `R${i}`, saleId: 'S1', number: i + 1, dueDate: d(x.due_date), amount: BigInt(x.amount) })),
      });
      const back = plan(custom, { schedule: [], months: 12 });
      expect(back.schedule).toEqual([]);
      expect(back.summary.schedule).toHaveLength(12);
    });

    it('hech narsa o‘zgarmasa — bo‘sh farq (yozuv ham, audit ham yo‘q)', () => {
      const r = plan(planSale(), { price: 15000, buyer_name: 'Ali Valiyev' });
      expect(r.after).toEqual({});
    });
  });

  describe('rad etish (tushunarli xato bilan)', () => {
    const codeOf = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return (e as { getResponse(): { code: string; message: string } }).getResponse();
      }
      throw new Error('xato kutilgan edi');
    };

    it('yangi jami to‘langanidan kam — TOTAL_BELOW_PAID', () => {
      const res = codeOf(() => plan(planSale(), { price: 8000 }));
      expect(res.code).toBe('TOTAL_BELOW_PAID');
      expect(res.message).toContain('$8 000');
      expect(res.message).toContain('$9 000');
    });

    it('bekor qilingan sotuv — SALE_CANCELLED', () => {
      expect(codeOf(() => plan(planSale({ status: 'CANCELLED' }), { price: 14000 })).code).toBe('SALE_CANCELLED');
    });

    it('bo‘sh so‘rov — NOTHING_TO_UPDATE', () => {
      expect(codeOf(() => plan(planSale(), {})).code).toBe('NOTHING_TO_UPDATE');
    });

    it('naqd sotuvga nasiya shartlari — CASH_SALE_TERMS', () => {
      expect(codeOf(() => plan(cashSale(), { months: 6 })).code).toBe('CASH_SALE_TERMS');
    });

    it('noto‘g‘ri shartlar: boshlang‘ich ≥ narx, amalda > kelishilgan, sana chegaradan tashqari, jadval yig‘indisi', () => {
      expect(codeOf(() => plan(planSale(), { down_payment: 15000 })).code).toBe('INVALID_DOWN_PAYMENT');
      expect(codeOf(() => plan(planSale(), { actual_down_payment: 3500 })).code).toBe('ACTUAL_DOWN_EXCEEDS_DOWN');
      expect(codeOf(() => plan(planSale(), { first_due_date: '2026-06-01' })).code).toBe('FIRST_DUE_DATE_BEFORE_SALE');
      expect(codeOf(() => plan(planSale(), { first_due_date: '2026-09-02' })).code).toBe('FIRST_DUE_DATE_TOO_FAR');
      expect(
        codeOf(() => plan(planSale(), { schedule: [{ due_date: '2026-07-01', amount: 5000 }, { due_date: '2026-08-01', amount: 6000 }] })).code,
      ).toBe('SCHEDULE_SUM_MISMATCH');
      expect(codeOf(() => plan(planSale(), { buyer_name: '  ' })).code).toBe('INVALID_BUYER_NAME');
    });

    it('DTO: muddat 0 yoki 121, manfiy summa, noto‘g‘ri sana — 400', async () => {
      for (const body of [{ months: 0 }, { months: 121 }, { price: 0 }, { down_payment: -1 }, { first_due_date: '2026-02-30' }]) {
        const errors = await validate(plainToInstance(UpdateSaleDto, body));
        expect(errors.length).toBeGreaterThan(0);
      }
      expect(await validate(plainToInstance(UpdateSaleDto, { actual_down_payment: null, months: 6 }))).toHaveLength(0);
    });
  });

  describe('tranzaksiya: qator qulfi, yozuvlar va audit', () => {
    function mockPrisma(sale: EditableSale) {
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        sale: {
          findUniqueOrThrow: vi.fn().mockResolvedValue(sale),
          update: vi.fn().mockResolvedValue({}),
        },
        saleSchedule: {
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
          createMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        payment: {
          update: vi.fn().mockResolvedValue({}),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          create: vi.fn().mockResolvedValue({}),
        },
        dealership: { update: vi.fn().mockResolvedValue({ receiptCounter: 42 }) },
        auditLog: { create: vi.fn().mockResolvedValue({}) },
      };
      const prisma = {
        sale: { findFirst: vi.fn().mockResolvedValue({ id: sale.id }) },
        $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
      };
      return { tx, prisma };
    }

    const ctxOf = (prisma: unknown) => ({
      prisma: prisma as never,
      summaryService: summary,
      getSaleById: vi.fn().mockResolvedValue({ id: 'S1' }),
      actor: { userId: 'U1', name: 'Egasi' },
    });

    it('qulf → qayta o‘qish → yozish → audit (eski va yangi qiymatlar bilan)', async () => {
      const { tx, prisma } = mockPrisma(planSale());
      const ctx = ctxOf(prisma);
      await updateSale(ctx, 'D1', 'S1', { price: 13500, actual_down_payment: 2500 });

      const lockSql = (tx.$queryRaw.mock.calls[0][0] as TemplateStringsArray).join('?');
      expect(lockSql).toContain('FOR UPDATE');
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.sale.findUniqueOrThrow.mock.invocationCallOrder[0]);
      expect(tx.sale.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'S1' } }));
      expect(tx.payment.update).toHaveBeenCalledWith({ where: { id: 'P0' }, data: { amount: 2500n } });
      const audit = tx.auditLog.create.mock.calls[0][0].data;
      expect(audit).toMatchObject({ action: 'sale.update', entity: 'sale', entityId: 'S1', dealershipId: 'D1' });
      expect(audit.payload.before).toMatchObject({ price: 15000, actual_down_payment: null });
      expect(audit.payload.after).toMatchObject({ price: 13500, actual_down_payment: 2500 });
      expect(audit.payload.by).toBe('Egasi');
      expect(ctx.getSaleById).toHaveBeenCalledWith('D1', 'S1');
    });

    it('jadval almashtirilsa — eski qatorlar o‘chadi, yangilari yoziladi; yangi boshlang‘ichga kvitansiya raqami', async () => {
      const { tx, prisma } = mockPrisma(planSale({ downPayment: 0n, payments: [] }));
      await updateSale(ctxOf(prisma), 'D1', 'S1', {
        down_payment: 3000,
        schedule: [
          { due_date: '2026-07-01', amount: 6000 },
          { due_date: '2026-08-01', amount: 6000 },
        ],
      });
      expect(tx.saleSchedule.deleteMany).toHaveBeenCalledWith({ where: { saleId: 'S1' } });
      expect(tx.saleSchedule.createMany.mock.calls[0][0].data).toHaveLength(2);
      expect(tx.dealership.update).toHaveBeenCalled();
      expect(tx.payment.create.mock.calls[0][0].data).toMatchObject({ kind: 'DOWN', amount: 3000n, createdByName: 'Egasi' });
    });

    it('qulf ostida bekor qilingan bo‘lib chiqsa — hech narsa yozilmaydi', async () => {
      const { tx, prisma } = mockPrisma(planSale({ status: 'CANCELLED' }));
      await expect(updateSale(ctxOf(prisma), 'D1', 'S1', { price: 14000 })).rejects.toMatchObject({ status: 409 });
      expect(tx.sale.update).not.toHaveBeenCalled();
      expect(tx.auditLog.create).not.toHaveBeenCalled();
    });

    it('o‘zgarish yo‘q — yozuv ham, audit ham yo‘q', async () => {
      const { tx, prisma } = mockPrisma(planSale());
      await updateSale(ctxOf(prisma), 'D1', 'S1', { price: 15000 });
      expect(tx.sale.update).not.toHaveBeenCalled();
      expect(tx.auditLog.create).not.toHaveBeenCalled();
    });

    it('boshqa salonning sotuvi — 404', async () => {
      const { prisma } = mockPrisma(planSale());
      prisma.sale.findFirst.mockResolvedValue(null);
      await expect(updateSale(ctxOf(prisma), 'D2', 'S1', { price: 14000 })).rejects.toMatchObject({ status: 404 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});

