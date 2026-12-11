import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SalesService } from './sales.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { CancelSaleDto } from './dto/cancel-sale.dto.js';
import { cancelledSummary, formatCancel, paidOf, resolveRefund } from './sales-cancel.js';
import { formatSale } from './sales-format.js';

const errorCode = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e: any) {
    return e?.getResponse?.()?.code ?? e?.message;
  }
};

/** Audit misoli: jami to'langan $8 000 (boshlang'ich $4 000 + 4 × $1 000). */
const PAYMENTS = [
  { amount: 4000n, contractAmount: null, isVoided: false },
  { amount: 1000n, contractAmount: null, isVoided: false },
  { amount: 1000n, contractAmount: null, isVoided: false },
  { amount: 1000n, contractAmount: null, isVoided: false },
  { amount: 1000n, contractAmount: null, isVoided: false },
];

function setup(sale: Record<string, unknown> = {}, payments = PAYMENTS) {
  const tx: any = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    payment: {
      findMany: vi.fn().mockResolvedValue(payments),
      updateMany: vi.fn(),
    },
    sale: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    car: {
      update: vi.fn(),
      findUnique: vi.fn().mockResolvedValue({ plateNormalized: '01A123BC' }),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    auditLog: { create: vi.fn() },
  };
  const prisma: any = {
    sale: {
      findFirst: vi.fn().mockResolvedValue({
        id: 's-1',
        status: 'ACTIVE',
        carId: 'c-1',
        isLegacy: false,
        ...sale,
      }),
    },
    $transaction: vi.fn(async (cb: any) => cb(tx)),
  };
  const storage: any = { remove: vi.fn() };
  const service = new SalesService(prisma, new SaleSummaryService(), {} as any, storage);
  return { tx, prisma, service, storage };
}

describe('Y-6: bekor qilishda davlat raqami takrori', () => {
  it('shu raqamli boshqa mashina omborda bo‘lsa 409, mashina o‘zgarmaydi', async () => {
    const { tx, service } = setup();
    tx.car.findFirst.mockResolvedValue({ id: 'other' });
    await expect(service.cancelSale('d-1', 's-1', 'xato', 0)).rejects.toThrow(/omborda/);
    expect(tx.car.update).not.toHaveBeenCalled();
  });
});

describe('M-1: sotuvni bekor qilish — qaytarilgan summa yoziladi, to‘lovlar saqlanadi', () => {
  it('$6 500 qaytarildi: to‘lovlar void emas, sotuvda summa/sana/kim, mashina omborga, audit', async () => {
    const { tx, service } = setup();
    const res = await service.cancelSale('d-1', 's-1', 'Mijoz qaytardi', 6500, {
      userId: 'u-1',
      name: 'Egasi',
    });

    expect(res).toMatchObject({ paid: 8000, refund_amount: 6500, kept_amount: 1500, legacy: false });
    expect(res.refund_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(tx.$queryRaw).toHaveBeenCalled(); // to'lov bilan bir navbat (FOR UPDATE)
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    const data = tx.sale.updateMany.mock.calls[0][0].data;
    expect(data).toMatchObject({
      status: 'CANCELLED',
      refundAmount: 6500n,
      refundByUserId: 'u-1',
      refundByName: 'Egasi',
      cancelReason: 'Mijoz qaytardi',
      publicToken: null,
    });
    expect(data.refundDate).toBeInstanceOf(Date);
    expect(tx.car.update).toHaveBeenCalledWith({ where: { id: 'c-1' }, data: { status: 'STOCK' } });
    expect(tx.auditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'sale.cancel',
      payload: { reason: 'Mijoz qaytardi', paid: 8000, refund_amount: 6500, kept_amount: 1500 },
    });
  });

  it('summa berilmasa — hammasi qaytarilgan (eski klientlar), 0 — hammasi ushlab qolingan', async () => {
    const a = setup();
    expect(await a.service.cancelSale('d-1', 's-1', 'Sabab')).toMatchObject({
      refund_amount: 8000,
      kept_amount: 0,
    });
    const b = setup();
    expect(await b.service.cancelSale('d-1', 's-1', 'Sabab', 0)).toMatchObject({
      refund_amount: 0,
      kept_amount: 8000,
    });
  });

  it('to‘langandan ko‘p qaytarib bo‘lmaydi — 400, hech narsa o‘zgarmaydi', async () => {
    const { tx, service } = setup();
    expect(await errorCode(service.cancelSale('d-1', 's-1', 'Sabab', 8001))).toBe(
      'REFUND_EXCEEDS_PAID',
    );
    expect(tx.sale.updateMany).not.toHaveBeenCalled();
    expect(tx.car.update).not.toHaveBeenCalled();
  });

  it('shartnoma valyutasidagi summa (contract_amount) hisoblanadi, void to‘lov hisoblanmaydi', () => {
    expect(
      paidOf([
        { amount: 12_650_000n, contractAmount: 1000n, isVoided: false },
        { amount: 500n, contractAmount: null, isVoided: true },
        { amount: 300n, contractAmount: null },
      ]),
    ).toBe(1300);
    expect(resolveRefund(1300, undefined)).toBe(1300);
    expect(() => resolveRefund(1300, -1)).toThrow();
    expect(() => resolveRefund(1300, 1.5)).toThrow();
  });

  it('O-1: avvalgi sotuv — to‘lovlar void, qaytarish yozilmaydi, mashina ombordan yashiriladi', async () => {
    const { tx, service } = setup({ isLegacy: true });
    const res = await service.cancelSale('d-1', 's-1', 'Xato kiritilgan', 500);
    expect(res).toMatchObject({ refund_amount: null, kept_amount: 0, refund_date: null, legacy: true });
    expect(tx.payment.updateMany.mock.calls[0][0]).toMatchObject({
      where: { saleId: 's-1', isVoided: false },
      data: { isVoided: true },
    });
    expect(tx.sale.updateMany.mock.calls[0][0].data).toMatchObject({
      refundAmount: null,
      refundDate: null,
    });
    const carData = tx.car.update.mock.calls[0][0].data;
    expect(carData.deletedAt).toBeInstanceOf(Date);
    expect(carData.status).toBeUndefined();
  });

  it('DTO: refund_amount ixtiyoriy, manfiy va kasr — xato', async () => {
    const errs = async (o: object) =>
      (await validate(plainToInstance(CancelSaleDto, o))).map((e) => e.property);
    expect(await errs({ reason: 'Mijoz qaytardi' })).toEqual([]);
    expect(await errs({ reason: 'Mijoz qaytardi', refund_amount: 0 })).toEqual([]);
    expect(await errs({ reason: 'Mijoz qaytardi', refund_amount: -5 })).toEqual(['refund_amount']);
    expect(await errs({ reason: 'Mijoz qaytardi', refund_amount: 10.5 })).toEqual(['refund_amount']);
  });
});

describe('M-1: bekor qilingan sotuv javobi — qarz va kechikish yo‘q, cancel bloki', () => {
  const summary = new SaleSummaryService();
  const baseSale: any = {
    id: 's-1',
    carId: 'c-1',
    car: { id: 'c-1', model: 'Cobalt', year: 2020, plate: '01A123BC' },
    buyerName: 'Ali',
    buyerPhone: '',
    type: 'PLAN',
    saleDate: new Date('2026-07-05'),
    price: 12000n,
    downPayment: 4000n,
    actualDownPayment: null,
    months: 8,
    firstDueDate: new Date('2026-08-05'),
    ratePercent: 0,
    monthlyPayment: 1000n,
    lastPayment: 1000n,
    financed: 8000n,
    currency: 'USD',
    note: '',
    isLegacy: false,
    status: 'CANCELLED',
    cancelledAt: new Date('2026-12-10T08:00:00Z'),
    refundAmount: 6500n,
    refundDate: new Date('2026-12-10'),
    refundByName: 'Egasi',
    cancelReason: 'Mijoz qaytardi',
    createdAt: new Date('2026-07-05'),
    schedules: [],
  };
  const pays = [
    { amount: 4000n, kind: 'DOWN' },
    { amount: 1000n, kind: 'INSTALLMENT' },
    { amount: 1000n, kind: 'INSTALLMENT' },
    { amount: 1000n, kind: 'INSTALLMENT' },
    { amount: 1000n, kind: 'INSTALLMENT' },
  ];

  it('qaytarildi $6 500 · ushlab qolindi $1 500; qoldiq 0, kechikish yo‘q', () => {
    const raw = summary.calculateSaleSummary(baseSale, pays, '2027-03-01');
    expect(raw.is_overdue).toBe(true); // bekor qilinmagan bo'lsa kechikkan bo'lardi
    const out: any = formatSale(baseSale, raw);
    expect(out.cancel).toEqual({
      cancelled_at: '2026-12-10T08:00:00.000Z',
      reason: 'Mijoz qaytardi',
      refund_amount: 6500,
      refund_date: '2026-12-10',
      kept_amount: 1500,
      by: 'Egasi',
    });
    expect(out.summary).toMatchObject({
      paid: 8000,
      remaining: 0,
      overdue_amount: 0,
      overdue_days: 0,
      is_overdue: false,
      next: null,
    });
    expect(out.summary.schedule.some((i: any) => i.state === 'overdue')).toBe(false);
  });

  it('eski bekor qilish (refund NULL) — ushlab qolingan 0; faol sotuvda cancel = null', () => {
    expect(formatCancel({ ...baseSale, refundAmount: null, refundDate: null }, 0)).toMatchObject({
      refund_amount: null,
      kept_amount: 0,
    });
    const active = summary.calculateSaleSummary({ ...baseSale, status: 'ACTIVE' }, pays, '2026-12-01');
    const out: any = formatSale({ ...baseSale, status: 'ACTIVE' }, active);
    expect(out.cancel).toBeNull();
    expect(out.summary.remaining).toBe(active.remaining);
    expect(cancelledSummary(active).remaining).toBe(0);
  });
});

describe('M-1: bekor qilingan sotuvning to‘lovini void qilib bo‘lmaydi', () => {
  it('409 SALE_CANCELLED, tranzaksiya ochilmaydi', async () => {
    const prisma: any = {
      payment: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'p-1',
          isVoided: false,
          kind: 'INSTALLMENT',
          saleId: 's-1',
          sale: { status: 'CANCELLED' },
        }),
      },
      $transaction: vi.fn(),
    };
    const service = new PaymentsService(prisma, new SaleSummaryService(), {} as any);
    expect(await errorCode(service.voidPayment('d-1', 'p-1', { reason: 'xato' } as any))).toBe(
      'SALE_CANCELLED',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
