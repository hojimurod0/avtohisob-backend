import { describe, it, expect, beforeEach, vi } from 'vitest';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import {
  parsePagination,
  buildPaginatedResult,
} from '../../common/helpers/pagination.helper.js';
import { PaymentsService } from '../payments/payments.service.js';
import { AuthService, phoneAttemptsMap } from '../auth/auth.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SalesService } from './sales.service.js';
import {
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';

/** To'lov tranzaksiyasi: qator qulfi va qulf ostidagi qayta tekshiruv uchun standart soxta qiymatlar. */
const withTx = (prisma: any, tx: any) => ({
  $queryRaw: vi.fn().mockResolvedValue([]),
  ...tx,
  sale: { findUniqueOrThrow: vi.fn(() => prisma.sale.findFirst()), ...tx.sale },
  payment: { findFirst: vi.fn().mockResolvedValue(null), ...tx.payment },
});

describe('Ilova v1.5.0 Yangi Xususiyatlari Testlari', () => {
  describe('1. Sahifalash (Pagination) limit 500 gacha', () => {
    it('limit=500 validatsiyadan muvaffaqiyatli o‘tadi', async () => {
      const dto = plainToInstance(PaginationQueryDto, { page: 1, limit: 500 });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
      expect(dto.limit).toBe(500);
    });

    it('limit > 500 bo‘lsa validatsiya xatosi beradi', async () => {
      const dto = plainToInstance(PaginationQueryDto, { page: 1, limit: 501 });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
    });

    it('parsePagination va buildPaginatedResult limit=500 bo‘lganda sahifalarni to‘g‘ri hisoblaydi', () => {
      const parsed = parsePagination({ page: 2, limit: 500 });
      expect(parsed.limit).toBe(500);
      expect(parsed.skip).toBe(500);

      const res = buildPaginatedResult([], 1250, 1, 500);
      expect(res.meta.limit).toBe(500);
      expect(res.meta.total).toBe(1250);
      expect(res.meta.total_pages).toBe(3);
    });
  });

  describe('2. To‘lov takrorlanmasligi (Idempotency-Key 24 soat)', () => {
    let paymentsService: PaymentsService;
    let mockPrisma: any;
    let mockSummaryService: any;
    let mockFirebase: any;

    beforeEach(() => {
      mockPrisma = {
        sale: {
          findFirst: vi.fn(),
        },
        payment: {
          findFirst: vi.fn(),
          create: vi.fn(),
          findMany: vi.fn().mockResolvedValue([]),
        },
        dealership: {
          update: vi.fn(),
        },
        deviceToken: {
          findMany: vi.fn().mockResolvedValue([]),
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        notification: {
          create: vi.fn().mockResolvedValue({}),
        },
        $transaction: vi.fn(),
      };

      mockSummaryService = {
        calculateSaleSummary: vi.fn().mockReturnValue({
          total: 10000000,
          total_price: 10000000,
          paid: 2000000,
          remaining: 8000000,
          schedule: [],
        }),
      };

      mockFirebase = {
        sendToDevice: vi.fn().mockResolvedValue({ success: true }),
        sendMulticast: vi.fn().mockResolvedValue([]),
      };

      paymentsService = new PaymentsService(
        mockPrisma,
        mockSummaryService,
        mockFirebase,
      );
    });

    it('Shu diler uchun 24 soat ichida o‘sha Idempotency-Key bilan to‘lov mavjud bo‘lsa, yangi to‘lov yaratmay o‘shasini qaytaradi', async () => {
      const existingPayment = {
        id: 'payment-existing-uuid',
        dealershipId: 'diler-1',
        saleId: 'sale-1',
        amount: BigInt(500000),
        method: 'CASH',
        note: 'Oldingi to‘lov',
        receiptNumber: 'KVT-0001',
        idempotencyKey: 'idem-key-12345',
        createdAt: new Date(),
      };

      mockPrisma.sale.findFirst.mockResolvedValue({
        id: 'sale-1',
        dealershipId: 'diler-1',
        status: 'ACTIVE',
        payments: [existingPayment],
        car: {},
      });

      mockPrisma.payment.findFirst.mockResolvedValue(existingPayment);

      const result = await paymentsService.createPayment(
        'diler-1',
        'sale-1',
        { amount: 500000, method: 'cash', date: '2026-10-27' },
        'idem-key-12345',
      );

      expect(result.payment.id).toBe('payment-existing-uuid');
      expect(result.payment.receipt_number).toBe('KVT-0001');
      expect(mockPrisma.payment.create).not.toHaveBeenCalled();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('X-Device-Token yoki device_token berilsa, to‘lov qabul qilgan xodimning o‘ziga push yuborilmaydi (excludeDeviceToken)', async () => {
      mockPrisma.sale.findFirst.mockResolvedValue({
        id: 'sale-1',
        dealershipId: 'diler-1',
        status: 'ACTIVE',
        payments: [],
        car: { make: 'Chevrolet', model: 'Cobalt' },
        buyerName: 'Vali Aliyev',
      });

      mockPrisma.payment.findFirst.mockResolvedValue(null);

      mockPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback(withTx(mockPrisma, {
          dealership: {
            update: vi.fn().mockResolvedValue({ receiptCounter: 2 }),
          },
          payment: {
            create: vi.fn().mockResolvedValue({
              id: 'new-payment-uuid',
              dealershipId: 'diler-1',
              saleId: 'sale-1',
              amount: BigInt(500000),
              method: 'CASH',
              note: '',
              receiptNumber: 'KVT-0002',
              idempotencyKey: 'idem-key-new',
              createdAt: new Date(),
            }),
          },
          auditLog: {
            create: vi.fn().mockResolvedValue({}),
          },
        }));
      });

      mockPrisma.deviceToken.findMany.mockResolvedValue([
        { token: 'colleague-token-1' },
      ]);

      await paymentsService.createPayment(
        'diler-1',
        'sale-1',
        { amount: 500000, method: 'cash', date: '2026-10-27' },
        'idem-key-new',
        'my-caller-device-token',
      );

      expect(mockPrisma.deviceToken.findMany).toHaveBeenCalledWith({
        where: {
          dealershipId: 'diler-1',
          token: { not: 'my-caller-device-token' },
        },
      });
    });

    it('Nasiyada qisman to‘lov qilinganda (masalan 6000$ dan 3000$) "Qisman to‘lov qabul qilindi" push yuboriladi', async () => {
      mockPrisma.sale.findFirst.mockResolvedValue({
        id: 'sale-plan-1',
        dealershipId: 'diler-1',
        status: 'ACTIVE',
        type: 'PLAN',
        price: BigInt(6000),
        downPayment: BigInt(0),
        months: 1,
        payments: [],
        car: { make: 'Chevrolet', model: 'Onix' },
        buyerName: 'Jamshid Karimov',
      });

      mockPrisma.payment.findFirst.mockResolvedValue(null);
      mockPrisma.payment.findMany.mockResolvedValue([]);

      mockPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback(withTx(mockPrisma, {
          sale: {
            update: vi.fn().mockResolvedValue({}),
          },
          dealership: {
            update: vi.fn().mockResolvedValue({ receiptCounter: 3 }),
          },
          payment: {
            create: vi.fn().mockResolvedValue({
              id: 'payment-partial-uuid',
              dealershipId: 'diler-1',
              saleId: 'sale-plan-1',
              amount: BigInt(3000),
              method: 'CASH',
              note: 'Qisman tolov',
              receiptNumber: 'KVT-0003',
              idempotencyKey: null,
              createdAt: new Date(),
            }),
          },
          auditLog: {
            create: vi.fn().mockResolvedValue({}),
          },
        }));
      });

      mockPrisma.deviceToken.findMany.mockResolvedValue([
        { token: 'device-token-1' },
      ]);

      mockSummaryService.calculateSaleSummary.mockReturnValue({
        total: 6000,
        paid: 3000,
        remaining: 3000,
        paid_months: 0,
        is_closed: false,
        schedule: [
          {
            number: 1,
            dueDate: '2026-11-17',
            amount: 6000,
            covered: 3000,
            left: 3000,
            state: 'partial',
          },
        ],
      });

      const res = await paymentsService.createPayment(
        'diler-1',
        'sale-plan-1',
        {
          amount: 3000,
          method: 'cash',
          date: '2026-10-27',
        },
      );

      // Background push is non-blocking, wait for microtasks
      await new Promise((r) => setTimeout(r, 50));

      expect(res.payment.id).toBe('payment-partial-uuid');
      expect(mockFirebase.sendMulticast).toHaveBeenCalledWith(
        ['device-token-1'],
        expect.stringContaining('Qisman toʻlov qabul qilindi'),
        expect.stringContaining('qoldiq: 3 000 $'),
        expect.objectContaining({
          type: 'partial_payment',
          is_partial: 'true',
          partial_month: '1',
          partial_left: '3000',
        }),
        expect.any(Object),
      );
      expect(mockPrisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'partial_payment',
          title: expect.stringContaining('Qisman toʻlov'),
        }),
      });
    });
  });

  describe('3. PIN noto‘g‘ri kiritilganda telefon raqami bo‘yicha bloklash (Brute-Force)', () => {
    let authService: AuthService;
    let mockPrisma: any;
    let mockTokenService: any;

    beforeEach(() => {
      phoneAttemptsMap.clear();
      mockPrisma = {
        dealership: {
          findUnique: vi.fn(),
          update: vi.fn(),
        },
      };
      mockTokenService = {
        generateTokens: vi.fn(),
      };
      authService = new AuthService(mockPrisma, mockTokenService);
    });

    it('5 marta noto‘g‘ri urinishdan so‘ng telefon raqami 15 daqiqaga bloklanadi (429 TOO_MANY_REQUESTS)', async () => {
      mockPrisma.dealership.findUnique.mockResolvedValue(null);

      for (let i = 0; i < 4; i++) {
        await expect(
          authService.login({ phone: '+998901112233', password: 'wrong' }),
        ).rejects.toThrow(UnauthorizedException);
      }

      // 5-urinish
      try {
        await authService.login({ phone: '+998901112233', password: 'wrong' });
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(err.response.code).toBe('TOO_MANY_ATTEMPTS');
      }

      // 6-urinishda darhol bloklanganligi chiqadi
      try {
        await authService.login({ phone: '+998901112233', password: 'wrong' });
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(err.response.message).toContain('bloklandi');
      }
    });
  });

  describe('4. Barcha bildirishnomalarni o‘qilgan deb belgilash (POST /notifications/read-all)', () => {
    it('updated sonini qaytaradi', async () => {
      const mockPrisma: any = {
        notification: {
          updateMany: vi.fn().mockResolvedValue({ count: 7 }),
        },
      };
      const notificationsService = new NotificationsService(
        mockPrisma,
        {} as any,
        {} as any,
        {} as any,
      );

      const result = await notificationsService.markAllAsRead('diler-1');
      expect(result.updated).toBe(7);
      expect(result.marked_count).toBe(7);
    });
  });

  describe('5. Sinov va dummy maʼlumotlarni tozalash (SalesService.cleanupTestData)', () => {
    it('Wwssss, Aaaaaa kabi dummy sotuvlarni topadi va o‘chiradi', async () => {
      const mockPrisma: any = {
        sale: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'sale-real-1',
              buyerName: 'Abror Toshmatov',
              buyerPhone: '+998901234567',
              carId: 'car-1',
            },
            {
              id: 'sale-test-1',
              buyerName: 'Wwssss',
              buyerPhone: '+998991112233',
              carId: 'car-2',
            },
            {
              id: 'sale-test-2',
              buyerName: 'Aaaaaa',
              buyerPhone: '+998994445566',
              carId: 'car-3',
            },
          ]),
          delete: vi.fn().mockResolvedValue({}),
        },
        payment: {
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        notification: {
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        car: {
          update: vi.fn().mockResolvedValue({}),
        },
      };

      const salesService = new SalesService(mockPrisma, {} as any, {} as any);
      const res = await salesService.cleanupTestData('diler-1');

      expect(res.found).toBe(2);
      expect(res.cleaned).toBe(2);
      expect(mockPrisma.sale.delete).toHaveBeenCalledTimes(2);
      expect(mockPrisma.car.update).toHaveBeenCalledWith({
        where: { id: 'car-2' },
        data: { status: 'STOCK' },
      });
    });
  });
});
