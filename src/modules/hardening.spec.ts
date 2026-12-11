import { describe, expect, it, vi } from 'vitest';
import { SaleSummaryService } from '../common/services/sale-summary.service.js';
import { processDealershipReminders } from './notifications/notifications-reminders.js';
import { SalesService } from './sales/sales.service.js';
import { PaymentsService } from './payments/payments.service.js';
import { pruneAttempts, type PhoneAttemptState } from './auth/auth-lockout.js';
import { NotificationsService } from './notifications/notifications.service.js';
import {
  isTokenRevokedByPasswordChange,
  passwordVersion,
} from './auth/auth-tokens.js';
import { formatMoney } from '../common/helpers/format.helper.js';
import { CreatePaymentDto } from './payments/dto/create-payment.dto.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

/** Nest xatosining javobidagi `code`. */
async function errorCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    return (e as { getResponse?: () => { code?: string } }).getResponse?.()
      .code;
  }
  return undefined;
}


describe('Kunlik eslatmalar: push faqat bitta umumiy xabarda', () => {
  it('har bir qarzdor yozuvi push’siz saqlanadi, umumiy xabar push bilan', async () => {
    const sale = {
      id: 's-1',
      buyerName: 'Ali',
      type: 'PLAN',
      saleDate: new Date('2026-01-01'),
      price: 1000n,
      downPayment: 0n,
      actualDownPayment: null,
      months: 2,
      firstDueDate: new Date('2026-02-01'),
      schedules: [],
      payments: [],
    };
    const send = vi.fn().mockResolvedValue({});
    await processDealershipReminders(
      {
        prisma: {
          sale: { findMany: vi.fn().mockResolvedValue([sale]) },
          notification: { findUnique: vi.fn().mockResolvedValue(null) },
        } as any,
        summaryService: new SaleSummaryService(),
        sendAndSaveNotification: send,
      },
      'd-1',
      '2026-11-30',
    );

    const general = send.mock.calls.filter((c) => c[1] === 'general');
    const overdue = send.mock.calls.filter((c) => c[1] === 'overdue');
    expect(general).toHaveLength(1);
    expect(general[0][6]).toBeUndefined(); // push yuboriladi (standart)
    expect(overdue).toHaveLength(1);
    expect(overdue[0][6]).toBe(false); // faqat ro'yxatga yoziladi
  });
});

describe('Ikki marta bosish / bir vaqtdagi so‘rovlar', () => {
  it('sotuvni bir vaqtda ikkinchi marta bekor qilish — 409, to‘lovlar va mashinaga tegilmaydi', async () => {
    const tx: any = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      sale: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      payment: { updateMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      car: { update: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    const prisma: any = {
      sale: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: 's-1', status: 'ACTIVE', carId: 'c-1' }),
      },
      $transaction: vi.fn(async (cb: any) => cb(tx)),
    };
    const storage: any = { remove: vi.fn() };
    const service = new SalesService(
      prisma,
      new SaleSummaryService(),
      {} as any,
      storage,
    );

    expect(await errorCode(service.cancelSale('d-1', 's-1', 'x'))).toBe(
      'SALE_ALREADY_CANCELLED',
    );
    expect(tx.sale.updateMany.mock.calls[0][0].where).toMatchObject({
      id: 's-1',
      dealershipId: 'd-1',
      status: { not: 'CANCELLED' },
    });
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.car.update).not.toHaveBeenCalled();
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('to‘lovni bir vaqtda ikkinchi marta bekor qilish — 409, audit yozilmaydi', async () => {
    const tx: any = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      payment: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      sale: { update: vi.fn(), updateMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    const prisma: any = {
      payment: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'p-1',
          saleId: 's-1',
          kind: 'INSTALLMENT',
          isVoided: false,
          amount: 10n,
          sale: { id: 's-1', status: 'CLOSED', buyerName: 'Ali' },
        }),
      },
      $transaction: vi.fn(async (cb: any) => cb(tx)),
    };
    const service = new PaymentsService(
      prisma,
      new SaleSummaryService(),
      {} as any,
    );

    expect(
      await errorCode(service.voidPayment('d-1', 'p-1', { reason: 'x' })),
    ).toBe('PAYMENT_ALREADY_VOIDED');
    expect(tx.payment.updateMany.mock.calls[0][0].where).toMatchObject({
      id: 'p-1',
      dealershipId: 'd-1',
      isVoided: false,
    });
    expect(tx.sale.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('L-3: void sotuvni qulflaydi va holatni qulf ostidagi qoldiqdan aniqlaydi', async () => {
    const run = async (lockedStatus: string, paidAfterVoid: number) => {
      const tx: any = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        payment: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        sale: {
          findUniqueOrThrow: vi.fn().mockResolvedValue({
            id: 's-1',
            type: 'PLAN',
            price: 1000n,
            downPayment: 0n,
            months: 1,
            status: lockedStatus,
            saleDate: new Date('2025-01-01'),
            schedules: [],
            payments: [
              { amount: BigInt(paidAfterVoid), kind: 'INSTALLMENT', isVoided: false, date: new Date('2025-01-02') },
              { amount: 500n, kind: 'INSTALLMENT', isVoided: true, date: new Date('2025-01-03') },
            ],
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        auditLog: { create: vi.fn() },
      };
      const prisma: any = {
        payment: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'p-1', saleId: 's-1', kind: 'INSTALLMENT', isVoided: false, amount: 500n,
            // tranzaksiyadan oldin o'qilgan eski holat — ishlatilmasligi kerak
            sale: { id: 's-1', status: 'ACTIVE', buyerName: 'Ali' },
          }),
        },
        $transaction: vi.fn(async (cb: any) => cb(tx)),
      };
      const service = new PaymentsService(prisma, new SaleSummaryService(), {} as any);
      await service.voidPayment('d-1', 'p-1', { reason: 'x' });
      return tx;
    };

    const closedWithDebt = await run('CLOSED', 500);
    expect(closedWithDebt.$queryRaw).toHaveBeenCalled(); // FOR UPDATE
    expect(closedWithDebt.sale.updateMany).toHaveBeenCalledWith({
      where: { id: 's-1', status: 'CLOSED' },
      data: { status: 'ACTIVE' },
    });

    const active = await run('ACTIVE', 500);
    expect(active.sale.updateMany).not.toHaveBeenCalled();
  });

  it('avvalgi sotuv qayta yuborilsa — yangi mashina/sotuv yaratilmaydi, avvalgisi qaytadi', async () => {
    const stub = {
      id: 'dup',
      carId: 'c',
      car: { id: 'c', model: 'Nexia', year: 2018, plate: '01A123BC' },
      schedules: [],
      payments: [],
      type: 'PLAN',
      saleDate: new Date('2025-03-10'),
      price: 7000n,
      downPayment: 1000n,
      actualDownPayment: 1000n,
      months: 4,
      firstDueDate: null,
      ratePercent: 0,
      monthlyPayment: 0n,
      lastPayment: 0n,
      financed: 6000n,
      currency: 'USD',
      note: '',
      status: 'ACTIVE',
      isLegacy: true,
      createdAt: new Date(),
      buyerName: 'Vali',
      buyerPhone: '',
    };
    const prisma: any = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      sale: {
        findMany: vi.fn().mockResolvedValue([{ id: 'dup' }]),
        findFirst: vi.fn().mockResolvedValue(stub),
        create: vi.fn(),
      },
      car: { create: vi.fn() },
      $transaction: vi.fn(async (cb: any) => cb(prisma)),
    };
    const service = new SalesService(
      prisma,
      new SaleSummaryService(),
      {} as any,
      {} as any,
    );

    const res = await service.createLegacySale('d-1', {
      car: { model: 'Nexia', year: 2018, plate: '01A123BC', price: 4000 },
      sale: {
        buyer_name: 'Vali',
        sale_date: '2025-03-10',
        price: 7000,
        down_payment: 1000,
        months: 4,
      },
    });

    expect(res.id).toBe('dup');
    expect(prisma.$executeRaw).toHaveBeenCalled(); // diler bo'yicha navbat (advisory lock)
    expect(prisma.car.create).not.toHaveBeenCalled();
    expect(prisma.sale.create).not.toHaveBeenCalled();
  });
});

describe('Nasiya jadvali sanasi', () => {
  it('qo‘lda kiritilgan jadvalning 1-oyi sotuv sanasidan oldin bo‘lsa — 422', async () => {
    const prisma: any = { $transaction: vi.fn() };
    const service = new SalesService(
      prisma,
      new SaleSummaryService(),
      {} as any,
      {} as any,
    );
    const code = await errorCode(
      service.createSale('d-1', {
        car_id: 'c-1',
        buyer_name: 'Ali',
        type: 'plan',
        sale_date: '2026-01-10',
        price: 3000,
        down_payment: 0,
        months: 2,
        schedule: [
          { due_date: '2026-01-05', amount: 1000 },
          { due_date: '2026-02-05', amount: 2000 },
        ],
      }),
    );
    expect(code).toBe('FIRST_DUE_DATE_BEFORE_SALE');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('Login: xato urinishlar xaritasi cheksiz o‘smaydi', () => {
  it('chegarada bloki tugaganlar, keyin eng eskilari o‘chadi; faol bloklar saqlanadi', () => {
    const now = 1_000_000;
    const map = new Map<string, PhoneAttemptState>([
      ['old-1', { attempts: 1 }],
      ['locked', { attempts: 5, lockedUntil: now + 60_000 }],
      ['expired', { attempts: 5, lockedUntil: now - 1 }],
      ['old-2', { attempts: 2 }],
    ]);
    pruneAttempts(map, now, 4);
    expect([...map.keys()]).toEqual(['locked']);

    const small = new Map<string, PhoneAttemptState>([['a', { attempts: 1 }]]);
    pruneAttempts(small, now, 4);
    expect(small.size).toBe(1); // chegaraga yetmagan — tegilmaydi
  });
});

describe('Parol almashgach eski tokenlar yopiladi', () => {
  it('bir soniya ichida berilgan eski token ham (pv aniq taqqoslanadi)', () => {
    const changedAt = new Date('2026-11-30T10:00:00.700Z');
    const sameSecondIat = Math.floor(changedAt.getTime() / 1000);
    expect(
      isTokenRevokedByPasswordChange({ pv: 0, iat: sameSecondIat }, changedAt),
    ).toBe(true);
    expect(
      isTokenRevokedByPasswordChange(
        { pv: passwordVersion(changedAt), iat: sameSecondIat },
        changedAt,
      ),
    ).toBe(false);
  });

  it('pv siz eski tokenlar avvalgidek iat bo‘yicha; parol almashmagan bo‘lsa hech narsa yopilmaydi', () => {
    const changedAt = new Date('2026-11-30T10:00:00.000Z');
    expect(
      isTokenRevokedByPasswordChange(
        { iat: changedAt.getTime() / 1000 - 5 },
        changedAt,
      ),
    ).toBe(true);
    expect(
      isTokenRevokedByPasswordChange(
        { iat: changedAt.getTime() / 1000 + 5 },
        changedAt,
      ),
    ).toBe(false);
    expect(isTokenRevokedByPasswordChange({ pv: 0 }, null)).toBe(false);
  });
});

describe('B10: bildirishnoma matni', () => {
  it('summa "$4 550" ko‘rinishida', () => {
    expect(formatMoney(4550)).toBe('$4 550');
    expect(formatMoney(10001n)).toBe('$10 001');
    expect(formatMoney(0)).toBe('$0');
    expect(formatMoney(1234567)).toBe('$1 234 567');
    expect(formatMoney(-120)).toBe('-$120');
  });

  it('to‘lov usuli katta harf bilan kelsa ham qabul qilinadi, noma’lumi rad etiladi', async () => {
    const ok = plainToInstance(CreatePaymentDto, {
      amount: 10,
      date: '2026-11-30',
      method: 'CARD',
    });
    expect(await validate(ok)).toHaveLength(0);
    expect(ok.method).toBe('card');
    const bad = plainToInstance(CreatePaymentDto, {
      amount: 10,
      date: '2026-11-30',
      method: 'bitcoin',
    });
    expect((await validate(bad)).map((e) => e.property)).toContain('method');
  });
});

describe('Bildirishnomalar: o‘qilmaganlar soni', () => {
  const setup = () => {
    const prisma: any = {
      notification: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn(async ({ where }: any) =>
          where.readAt === null ? 52 : 60,
        ),
      },
    };
    return {
      service: new NotificationsService(
        prisma,
        {} as any,
        {} as any,
        new SaleSummaryService(),
      ),
      prisma,
    };
  };

  it('ro‘yxat meta’sida barcha o‘qilmaganlar soni (sahifadan qat’i nazar)', async () => {
    const { service, prisma } = setup();
    const res = await service.getNotifications('d-1', { page: 1, limit: 50 });
    expect(res.meta).toMatchObject({ total: 60, unread_count: 52 });
    expect(prisma.notification.count).toHaveBeenCalledWith({
      where: { dealershipId: 'd-1', readAt: null },
    });
    const grouped = await service.getNotifications('d-1', {
      group: 'payments',
    });
    expect(grouped.meta.unread_count).toBe(52);
  });

  it('alohida unread-count', async () => {
    expect(await setup().service.getUnreadCount('d-1')).toEqual({
      unread_count: 52,
    });
  });
});
