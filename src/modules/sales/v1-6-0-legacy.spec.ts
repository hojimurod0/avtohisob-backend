import { describe, it, expect, beforeEach, vi } from 'vitest';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { HttpException } from '@nestjs/common';
import { CreateCarDto } from '../cars/dto/create-car.dto.js';
import { CarsService } from '../cars/cars.service.js';
import { CreateLegacySaleDto } from './dto/create-legacy-sale.dto.js';
import { SalesService } from './sales.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { PaymentsService } from '../payments/payments.service.js';

describe('v1.6.0 "Avvalgi mashinalar" (Legacy / Arxiv) Testlari', () => {
  let mockPrisma: any;
  let mockFirebase: any;

  beforeEach(() => {
    mockFirebase = {
      sendMulticast: vi.fn().mockResolvedValue([]),
    };

    mockPrisma = {
      dealership: {
        findUnique: vi.fn().mockResolvedValue({ receiptCounter: 10 }),
        update: vi.fn().mockResolvedValue({ receiptCounter: 11 }),
      },
      car: {
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn(),
      },
      sale: {
        findFirst: vi.fn(),
        // To'lov tranzaksiyasi qulf ostida shartnomani qayta o'qiydi
        findUniqueOrThrow: vi.fn(() => mockPrisma.sale.findFirst()),
        // Avvalgi sotuvning dublikat tekshiruvi: odatda dublikat yo'q
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
      saleSchedule: {
        create: vi.fn(),
        createMany: vi.fn().mockResolvedValue({ count: 2 }),
        findMany: vi.fn(),
        deleteMany: vi.fn(),
      },
      payment: {
        create: vi.fn().mockImplementation((args: any) =>
          Promise.resolve({
            id: 'p-' + Math.random(),
            amount: args?.data?.amount || BigInt(0),
            receiptNumber: args?.data?.receiptNumber || 'REC-001',
          }),
        ),
        findMany: vi.fn(),
        findFirst: vi.fn(),
      },
      notification: {
        create: vi.fn(),
      },
      auditLog: {
        create: vi.fn(),
      },
      deviceToken: {
        findMany: vi.fn().mockResolvedValue([{ token: 'tok-1' }]),
      },
      $queryRaw: vi.fn().mockResolvedValue([]),
      $executeRaw: vi.fn().mockResolvedValue(1),
      carExpense: { groupBy: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
    };
  });

  describe('1. Mashina sotuvchisi (seller_name, seller_phone)', () => {
    it("DTO to'g'ri seller_phone (+998901234567) va seller_name ni qabul qiladi", async () => {
      const dto = plainToInstance(CreateCarDto, {
        model: 'Cobalt',
        year: 2021,
        price: 9000,
        seller_name: 'Alisher Usmonov',
        seller_phone: '+998901234567',
      });
      const errors = await validate(dto);
      expect(errors.filter((e) => e.property === 'seller_phone')).toHaveLength(
        0,
      );
    });

    it("DTO bo'sh seller_phone ni qabul qiladi", async () => {
      const dto = plainToInstance(CreateCarDto, {
        model: 'Cobalt',
        year: 2021,
        price: 9000,
        seller_name: 'Alisher',
        seller_phone: '',
      });
      const errors = await validate(dto);
      expect(errors.filter((e) => e.property === 'seller_phone')).toHaveLength(
        0,
      );
    });

    it("Noto'g'ri formatdagi seller_phone DTO validatsiyasidan o'tmaydi", async () => {
      const dto = plainToInstance(CreateCarDto, {
        model: 'Cobalt',
        year: 2021,
        price: 9000,
        seller_phone: '998901234567',
      });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'seller_phone')).toBe(true);
    });

    it('CarsService sotilgan mashinada ham seller_* ni tahrirlashga ruxsat beradi', async () => {
      const carsService = new CarsService(mockPrisma as any, {} as any);
      mockPrisma.car.findFirst.mockResolvedValue({
        id: 'car-1',
        dealershipId: 'd-1',
        status: 'SOLD',
        model: 'Gentra',
        price: BigInt(10000),
      });
      mockPrisma.car.update.mockResolvedValue({
        id: 'car-1',
        dealershipId: 'd-1',
        status: 'SOLD',
        model: 'Gentra',
        price: BigInt(10000),
        sellerName: 'Vali Karimov',
        sellerPhone: '+998991234567',
      });

      const res = await carsService.updateCar('d-1', 'car-1', {
        seller_name: 'Vali Karimov',
        seller_phone: '+998991234567',
      });

      expect(res.seller_name).toBe('Vali Karimov');
      expect(res.seller_phone).toBe('+998991234567');
      expect(mockPrisma.car.update).toHaveBeenCalled();
    });

    it('CarsService sotilgan mashinada narx yoki modelni tahrirlashga ruxsat bermaydi (422)', async () => {
      const carsService = new CarsService(mockPrisma as any, {} as any);
      mockPrisma.car.findFirst.mockResolvedValue({
        id: 'car-1',
        dealershipId: 'd-1',
        status: 'SOLD',
        model: 'Gentra',
      });

      await expect(
        carsService.updateCar('d-1', 'car-1', {
          model: 'Cobalt',
        }),
      ).rejects.toThrow(HttpException);
    });
  });

  describe('2. Custom Schedule va Legacy Sale Validatsiyasi', () => {
    it('Summa qoldiqqa teng bo\'lmasa 422: "Oylar yig‘indisi qoldiqqa teng bo‘lishi kerak"', () => {
      const salesService = new SalesService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
        {} as any,
      );

      const schedule = [
        { due_date: '2023-02-15', amount: 2000 },
        { due_date: '2023-03-15', amount: 2000 },
      ];

      expect(() => {
        (salesService as any).validateCustomSchedule(
          true,
          5000,
          0,
          2,
          '2023-02-15',
          schedule,
        );
      }).toThrow('Oylar yig‘indisi qoldiqqa teng bo‘lishi kerak');
    });

    it("Schedule oylar soni months ga teng bo'lmasa 422 qaytaradi", () => {
      const salesService = new SalesService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
        {} as any,
      );

      const schedule = [{ due_date: '2023-02-15', amount: 5000 }];

      expect(() => {
        (salesService as any).validateCustomSchedule(
          true,
          5000,
          0,
          2,
          '2023-02-15',
          schedule,
        );
      }).toThrow('Jadvaldagi oylar soni');
    });

    it("Schedule sanalari qat'iy o'sib bormasa 422 qaytaradi", () => {
      const salesService = new SalesService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
        {} as any,
      );

      const schedule = [
        { due_date: '2023-03-15', amount: 2500 },
        { due_date: '2023-02-15', amount: 2500 },
      ];

      expect(() => {
        (salesService as any).validateCustomSchedule(
          true,
          5000,
          0,
          2,
          '2023-03-15',
          schedule,
        );
      }).toThrow('ketma-ket o‘sib borishi kerak');
    });

    it("Legacy sotuvda first_due_date sotuv sanasidan oldin bo'lsa 422 qaytaradi", async () => {
      const salesService = new SalesService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
        {} as any,
      );

      mockPrisma.car.findFirst.mockResolvedValue({
        id: 'car-1',
        dealershipId: 'd-1',
        status: 'STOCK',
        price: BigInt(10000),
      });

      await expect(
        salesService.createSale('d-1', {
          car_id: 'car-1',
          buyer_name: 'Ali',
          buyer_phone: '+998901234567',
          type: 'plan',
          sale_date: '2023-05-10',
          price: 10000,
          down_payment: 2000,
          months: 2,
          first_due_date: '2023-04-10',
          is_legacy: true,
          schedule: [
            { due_date: '2023-04-10', amount: 4000 },
            { due_date: '2023-05-10', amount: 4000 },
          ],
        }),
      ).rejects.toThrow(
        'Birinchi to‘lov sanasi sotuv kunidan keyin bo‘lishi kerak',
      );
    });
  });

  describe('3. SaleSummaryService Custom Schedule Hisob-kitobi', () => {
    it("Custom schedule bo'yicha hisoblaganda formulani emas, aniq schedule yozuvlarini ishlatadi", () => {
      const summaryService = new SaleSummaryService();
      const mockSale: any = {
        id: 'sale-1',
        dealershipId: 'd-1',
        carId: 'car-1',
        type: 'plan',
        buyerName: 'Aziz',
        buyerPhone: '+998901234567',
        saleDate: new Date('2023-01-15'),
        firstDueDate: new Date('2023-02-15'),
        price: BigInt(60000),
        downPayment: BigInt(10000),
        actualDownPayment: BigInt(10000),
        months: 6,
        isLegacy: true,
        schedules: [
          { number: 1, dueDate: new Date('2023-02-15'), amount: BigInt(8000) },
          { number: 2, dueDate: new Date('2023-03-15'), amount: BigInt(8000) },
          { number: 3, dueDate: new Date('2023-04-15'), amount: BigInt(9000) },
          { number: 4, dueDate: new Date('2023-05-15'), amount: BigInt(8000) },
          { number: 5, dueDate: new Date('2023-06-15'), amount: BigInt(8000) },
          { number: 6, dueDate: new Date('2023-07-15'), amount: BigInt(9000) },
        ],
      };

      const planMath = summaryService.calculateInstallmentPlan(
        60000,
        10000,
        6,
        mockSale.schedules,
      );
      expect(planMath.monthlyPayment).toBe(8000);
      expect(planMath.lastPayment).toBe(9000);
      expect(planMath.financed).toBe(50000);

      const mockPayments: any[] = [
        {
          id: 'p-1',
          amount: BigInt(8000),
          paymentDate: new Date('2023-02-15'),
          status: 'COMPLETED',
          kind: 'INSTALLMENT',
          isVoided: false,
        },
        {
          id: 'p-2',
          amount: BigInt(8000),
          paymentDate: new Date('2023-03-15'),
          status: 'COMPLETED',
          kind: 'INSTALLMENT',
          isVoided: false,
        },
      ];

      const summary = summaryService.calculateSaleSummary(
        mockSale,
        mockPayments,
        '2023-04-20',
      );

      expect(summary.paid_months).toBe(2);
      expect(summary.paid).toBe(16000);
      expect(summary.remaining).toBe(44000);
      expect(summary.overdue_amount).toBe(9000);
      expect(summary.schedule).toHaveLength(6);
      expect(summary.schedule[0].state).toBe('paid');
      expect(summary.schedule[1].state).toBe('paid');
      expect(summary.schedule[2].state).toBe('overdue');
      expect(summary.schedule[2].amount).toBe(9000);
    });
  });

  describe("4. O'tgan sanali to'lovlar va Bildirishnoma cheklanishi", () => {
    it("Kelajakdagi sana bilan to'lov kiritilganda 422 beradi", async () => {
      const paymentsService = new PaymentsService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
      );

      mockPrisma.sale.findFirst.mockResolvedValue({
        id: 'sale-1',
        dealershipId: 'd-1',
        saleDate: new Date('2023-01-15'),
        status: 'ACTIVE',
        isLegacy: true,
      });

      const futureDate = '2099-01-01';

      await expect(
        paymentsService.createPayment('d-1', 'sale-1', {
          amount: 5000,
          date: futureDate,
        }),
      ).rejects.toThrow('To‘lov sanasi kelajakda bo‘lishi mumkin emas');
    });

    it("O'tgan sanali legacy to'lovda push bildirishnoma yuborilmaydi", async () => {
      const paymentsService = new PaymentsService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
      );

      mockPrisma.sale.findFirst.mockResolvedValue({
        id: 'sale-1',
        dealershipId: 'd-1',
        saleDate: new Date('2023-01-15'),
        status: 'ACTIVE',
        isLegacy: true,
        car: { model: 'Lacetti' },
        payments: [],
      });

      const res = await paymentsService.createPayment('d-1', 'sale-1', {
        amount: 8000,
        date: '2023-02-15',
        note: '1-oy (avvalgi)',
      });

      expect(res.payment.receipt_number).toBe('KVT-000011');
      expect(mockFirebase.sendMulticast).not.toHaveBeenCalled();
      expect(mockPrisma.notification.create).not.toHaveBeenCalled();
    });
  });

  describe('5. POST /sales/legacy (Bitta tranzaksiya)', () => {
    it('Kelajakdagi oyni paid: true qilinsa 422 qaytaradi', async () => {
      const salesService = new SalesService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
        {} as any,
      );

      const dto: CreateLegacySaleDto = {
        car: {
          model: 'Cobalt',
          year: 2020,
          plate: '01A123BC',
          price: 60000,
        },
        sale: {
          buyer_name: 'Azizbek Karimov',
          buyer_phone: '+998901234567',
          sale_date: '2023-01-15',
          price: 60000,
          down_payment: 10000,
          months: 2,
          first_due_date: '2099-01-01',
        },
        schedule: [
          { due_date: '2099-01-01', amount: 25000, paid: true },
          { due_date: '2099-02-01', amount: 25000, paid: false },
        ],
      };

      await expect(salesService.createLegacySale('d-1', dto)).rejects.toThrow(
        'Kelajakdagi oyni to‘langan deb belgilab bo‘lmaydi',
      );
    });

    it("Muvaffaqiyatli legacy sotuv bitta tranzaksiyada mashina, sotuv va to'lovlarni yaratadi", async () => {
      const salesService = new SalesService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
        {} as any,
      );

      mockPrisma.car.create.mockResolvedValue({
        id: 'car-legacy-1',
        dealershipId: 'd-1',
        model: 'Cobalt',
        status: 'SOLD',
      });

      mockPrisma.sale.create.mockResolvedValue({
        id: 'sale-legacy-1',
        dealershipId: 'd-1',
        carId: 'car-legacy-1',
        isLegacy: true,
        type: 'INSTALLMENT',
        saleDate: new Date('2023-01-15'),
        firstDueDate: new Date('2023-02-15'),
        price: BigInt(60000),
        downPayment: BigInt(10000),
        actualDownPayment: BigInt(10000),
        months: 2,
      });

      mockPrisma.sale.findFirst.mockResolvedValue({
        id: 'sale-legacy-1',
        dealershipId: 'd-1',
        carId: 'car-legacy-1',
        isLegacy: true,
        type: 'INSTALLMENT',
        saleDate: new Date('2023-01-15'),
        firstDueDate: new Date('2023-02-15'),
        price: BigInt(60000),
        downPayment: BigInt(10000),
        actualDownPayment: BigInt(10000),
        months: 2,
        car: {
          id: 'car-legacy-1',
          model: 'Cobalt',
          plate: '01A123BC',
          year: 2020,
        },
        schedules: [
          { number: 1, dueDate: new Date('2023-02-15'), amount: BigInt(25000) },
          { number: 2, dueDate: new Date('2023-03-15'), amount: BigInt(25000) },
        ],
        payments: [
          {
            id: 'p-dp',
            amount: BigInt(10000),
            kind: 'DOWN_PAYMENT',
            status: 'COMPLETED',
          },
          {
            id: 'p-1',
            amount: BigInt(25000),
            kind: 'INSTALLMENT',
            status: 'COMPLETED',
          },
        ],
      });

      const dto: CreateLegacySaleDto = {
        car: {
          model: 'Cobalt',
          year: 2020,
          plate: '01A123BC',
          price: 60000,
          seller_name: 'Bekzod',
          seller_phone: '+998901112233',
        },
        sale: {
          buyer_name: 'Azizbek',
          buyer_phone: '+998901234567',
          sale_date: '2023-01-15',
          price: 60000,
          down_payment: 10000,
          months: 2,
          first_due_date: '2023-02-15',
        },
        schedule: [
          { due_date: '2023-02-15', amount: 25000, paid: true },
          { due_date: '2023-03-15', amount: 25000, paid: false },
        ],
      };

      const res = await salesService.createLegacySale('d-1', dto);

      expect(res.id).toBe('sale-legacy-1');
      expect(res.is_legacy).toBe(true);
      expect(res.schedule).toHaveLength(2);
      expect(mockFirebase.sendMulticast).not.toHaveBeenCalled();
      expect(mockPrisma.notification.create).not.toHaveBeenCalled();
    });
  });

  describe('6. Legacy Notes Migratsiyasi', () => {
    it("[[AVVALGI]] va [[JADVAL ...]] teglarini to'g'ri ajratadi va tozalaydi", async () => {
      const salesService = new SalesService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
        {} as any,
      );

      mockPrisma.sale.findMany.mockResolvedValue([
        {
          id: 's-old-1',
          isLegacy: false,
          note: '[[AVVALGI]] [[JADVAL 2023-02-15:8000;2023-03-15:8000]] Mijoz yaxshi odam',
          schedules: [],
        },
      ]);

      const result = await salesService.migrateLegacyNotes();

      expect(result.found).toBe(1);
      expect(result.migrated).toBe(1);
      expect(mockPrisma.sale.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 's-old-1' },
          data: {
            isLegacy: true,
            note: 'Mijoz yaxshi odam',
          },
        }),
      );
    });
  });

  describe("7. Daftardan ko'chirish: oylik summalar ixtiyoriy", () => {
    const saleStub = {
      id: 'sale-l',
      dealershipId: 'd-1',
      carId: 'car-l',
      isLegacy: true,
      type: 'PLAN',
      saleDate: new Date('2023-01-01'),
      price: BigInt(4000),
      downPayment: BigInt(3000),
      months: 4,
      car: { id: 'car-l', model: 'Labo', plate: '01A123BC', year: 2020 },
      schedules: [],
      payments: [],
    };

    const legacyDto = (
      schedule: CreateLegacySaleDto['schedule'],
    ): CreateLegacySaleDto => ({
      car: { model: 'Labo', year: 2020, plate: '01A123BC', price: 4000 },
      sale: {
        buyer_name: 'Azizbek',
        sale_date: '2023-01-01',
        price: 4000,
        down_payment: 3000,
        months: 4,
        first_due_date: '2023-02-01',
      },
      schedule,
    });

    const createdAmounts = () =>
      mockPrisma.saleSchedule.createMany.mock.calls[0][0].data.map((r: any) =>
        Number(r.amount),
      );

    const service = () =>
      new SalesService(
        mockPrisma as any,
        new SaleSummaryService(),
        mockFirebase as any,
        {} as any,
      );

    beforeEach(() => {
      mockPrisma.car.create.mockResolvedValue({ id: 'car-l' });
      mockPrisma.sale.create.mockResolvedValue({ ...saleStub });
      mockPrisma.sale.findFirst.mockResolvedValue({ ...saleStub });
    });

    const dates = ['2023-02-01', '2023-03-01', '2023-04-01', '2023-05-01'];

    it('Summalar bo‘sh bo‘lsa qoldiq oylarga teng bo‘linadi', async () => {
      await service().createLegacySale(
        'd-1',
        legacyDto(dates.map((due_date) => ({ due_date }))),
      );
      expect(createdAmounts()).toEqual([250, 250, 250, 250]);
    });

    it('Faqat ayrim oylar yozilsa, qolgani bo‘sh oylarga taqsimlanadi', async () => {
      await service().createLegacySale(
        'd-1',
        legacyDto(
          dates.map((due_date, i) => ({
            due_date,
            amount: i === 0 ? 400 : undefined,
          })),
        ),
      );
      expect(createdAmounts()).toEqual([400, 200, 200, 200]);
    });

    it('Yig‘indi qoldiqdan farq qilsa ham qabul qilinadi (daftardagi summa)', async () => {
      await service().createLegacySale(
        'd-1',
        legacyDto(dates.map((due_date) => ({ due_date, amount: 300 }))),
      );
      expect(createdAmounts()).toEqual([300, 300, 300, 300]);
    });

    it('Jadval yuborilmasa muddat va birinchi sanadan avtomatik tuziladi', async () => {
      await service().createLegacySale('d-1', legacyDto([]));
      const rows = mockPrisma.saleSchedule.createMany.mock.calls[0][0].data;
      expect(rows).toHaveLength(4);
      expect(createdAmounts()).toEqual([250, 250, 250, 250]);
    });

    it('Sotuvchi ma’lumoti shartnomaga nusxa (prev_owner_*) sifatida yoziladi', async () => {
      mockPrisma.car.create.mockResolvedValue({
        id: 'car-l',
        sellerName: 'Anvar',
        sellerPhone: '+998901112233',
        sellerPassport: 'AB1234567',
        sellerPinfl: '31234567890123',
      });
      await service().createLegacySale('d-1', legacyDto([]));
      expect(mockPrisma.sale.create.mock.calls[0][0].data).toMatchObject({
        prevOwnerName: 'Anvar',
        prevOwnerPhone: '+998901112233',
        prevOwnerPassport: 'AB1234567',
        prevOwnerPinfl: '31234567890123',
      });
    });

    it('Qoldiq bor-u muddat kiritilmasa 422 beradi', async () => {
      const dto = legacyDto([]);
      dto.sale.months = 0;
      await expect(service().createLegacySale('d-1', dto)).rejects.toThrow(
        'nasiya muddati',
      );
    });
  });
});
