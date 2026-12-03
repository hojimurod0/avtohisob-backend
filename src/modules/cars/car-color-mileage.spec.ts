import { describe, expect, it, vi } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { CarsService } from './cars.service.js';
import { formatCar } from './cars-format.js';
import { formatSale } from '../sales/sales-format.js';
import { CreateCarDto } from './dto/create-car.dto.js';
import { UpdateCarDto } from './dto/update-car.dto.js';
import { CreateLegacySaleDto } from '../sales/dto/create-legacy-sale.dto.js';
import { SalesService } from '../sales/sales.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';

/** main.ts dagi global ValidationPipe bilan bir xil sozlama (implicit conversion yoqilgan). */
const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  forbidNonWhitelisted: false,
  transformOptions: { enableImplicitConversion: true },
});

async function run<T>(metatype: new () => T, body: unknown): Promise<T> {
  return pipe.transform(body, { type: 'body', metatype }) as Promise<T>;
}

async function errorsOf(metatype: new () => unknown, body: unknown) {
  try {
    await run(metatype, body);
    return [] as string[];
  } catch (e: any) {
    const msg = e?.getResponse?.()?.message;
    return Array.isArray(msg) ? (msg as string[]) : [String(msg)];
  }
}

const baseCar = {
  id: 'car-1',
  dealershipId: 'd-1',
  model: 'Cobalt',
  year: 2021,
  plate: '01A123BC',
  plateNormalized: '01A123BC',
  status: 'STOCK',
  price: BigInt(9000),
  sellerName: '',
  sellerPhone: '',
  sellerPassport: '',
  sellerPinfl: '',
  sellerPassportPhoto: '',
  sellerPassportPhotoBack: '',
  color: '',
  mileage: null,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-01T10:00:00Z'),
  deletedAt: null,
  createdByUserId: null,
  createdByName: null,
} as any;

describe('Mashina rangi va probegi — DTO validatsiya', () => {
  const car = { model: 'Cobalt', year: 2021, plate: '01A123BC' };

  it('rang trim qilinadi, probeg butun son qabul qilinadi', async () => {
    const dto = await run(CreateCarDto, {
      ...car,
      color: '  Oq  ',
      mileage: 120000,
    });
    expect(dto.color).toBe('Oq');
    expect(dto.mileage).toBe(120000);
  });

  it('ikkalasi ham ixtiyoriy', async () => {
    const dto = await run(CreateCarDto, car);
    expect(dto.color).toBeUndefined();
    expect(dto.mileage).toBeUndefined();
  });

  it('raqamli matn probeg songa aylanadi; "" va null → null (0 emas)', async () => {
    expect(
      (await run(CreateCarDto, { ...car, mileage: '85000' })).mileage,
    ).toBe(85000);
    expect(
      (await run(CreateCarDto, { ...car, mileage: '' })).mileage,
    ).toBeNull();
    expect((await run(UpdateCarDto, { mileage: null })).mileage).toBeNull();
    expect((await run(CreateCarDto, { ...car, mileage: 0 })).mileage).toBe(0);
  });

  it('chegaralar: 2 000 000 km va 30 belgi qabul qilinadi', async () => {
    expect(
      await errorsOf(CreateCarDto, { ...car, mileage: 2_000_000 }),
    ).toEqual([]);
    expect(
      await errorsOf(CreateCarDto, { ...car, color: 'x'.repeat(30) }),
    ).toEqual([]);
    // Uzunroq, lekin trimdan keyin 30 belgi — o'tadi
    expect(
      await errorsOf(UpdateCarDto, { color: `  ${'x'.repeat(30)}  ` }),
    ).toEqual([]);
  });

  it.each([
    [{ mileage: -1 }, 'Probeg manfiy'],
    [{ mileage: 2_000_001 }, 'Probeg 2 000 000'],
    [{ mileage: 12.5 }, 'Probeg butun son'],
    [{ mileage: 'abc' }, 'Probeg butun son'],
    [{ color: 'x'.repeat(31) }, 'Rang 30 belgidan'],
    [{ color: ['Oq'] }, 'Rang matn'],
  ])('xato: %o', async (extra, expected) => {
    const cases: Array<[new () => unknown, unknown]> = [
      [CreateCarDto, { ...car, ...extra }],
      [UpdateCarDto, extra],
      [
        CreateLegacySaleDto,
        {
          car: { ...car, price: 9000, ...extra },
          sale: { buyer_name: 'Ali', sale_date: '2023-01-15', price: 9000, down_payment: 9000 },
        },
      ],
    ];
    for (const [type, body] of cases) {
      const errs = await errorsOf(type, body);
      expect(errs.join(' | ')).toContain(expected);
    }
  });

  it('legacy DTO car.color/car.mileage ni qabul qiladi', async () => {
    const dto = await run(CreateLegacySaleDto, {
      car: { ...car, price: 9000, color: ' Qora ', mileage: '40000' },
      sale: { buyer_name: 'Ali', sale_date: '2023-01-15', price: 9000, down_payment: 9000 },
    });
    expect(dto.car.color).toBe('Qora');
    expect(dto.car.mileage).toBe(40000);
  });
});

describe('Mashina rangi va probegi — format', () => {
  it('eski mashina: color "" va mileage null', () => {
    const { color: _c, mileage: _m, ...legacyRow } = baseCar;
    const out = formatCar(legacyRow, 0);
    expect(out.color).toBe('');
    expect(out.mileage).toBeNull();
  });

  it('qiymatlar javobga chiqadi (0 km ham)', () => {
    const out = formatCar({ ...baseCar, color: 'Oq', mileage: 0 }, 0);
    expect(out).toMatchObject({ color: 'Oq', mileage: 0 });
  });

  it('sotuv javobidagi car obyektida ham bor', () => {
    const sale: any = {
      id: 's-1',
      carId: 'car-1',
      car: {
        id: 'car-1',
        model: 'Cobalt',
        year: 2021,
        plate: '01A',
        color: 'Oq',
        mileage: 5,
      },
      type: 'CASH',
      saleDate: new Date('2026-12-01'),
      price: BigInt(1),
    };
    const summary: any = {};
    expect(formatSale(sale, summary).car).toMatchObject({
      color: 'Oq',
      mileage: 5,
    });
    const old = {
      ...sale,
      car: { id: 'car-1', model: 'C', year: 2021, plate: '01A' },
    };
    expect(formatSale(old, summary).car).toMatchObject({
      color: '',
      mileage: null,
    });
  });
});

describe('CarsService — rang va probeg saqlanadi', () => {
  function setup(existing: any = baseCar) {
    const tx = {
      car: {
        create: vi.fn(async ({ data }: any) => ({ ...baseCar, ...data })),
        update: vi.fn(async ({ data }: any) => ({
          ...existing,
          ...data,
          sales: [],
        })),
      },
      auditLog: { create: vi.fn() },
    };
    const prisma: any = {
      car: { findFirst: vi.fn().mockResolvedValue(null) },
      carExpense: { groupBy: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (cb: any) => cb(tx)),
    };
    return { service: new CarsService(prisma, {} as any), prisma, tx };
  }

  it('createCar: color/mileage bazaga va javobga', async () => {
    const { service, tx } = setup();
    const dto = await run(CreateCarDto, {
      model: 'Cobalt',
      year: 2021,
      plate: '01A123BC',
      color: ' Oq ',
      mileage: 120000,
    });
    const res = await service.createCar('d-1', dto);
    expect(tx.car.create.mock.calls[0][0].data).toMatchObject({
      color: 'Oq',
      mileage: 120000,
    });
    expect(res).toMatchObject({ color: 'Oq', mileage: 120000 });
  });

  it('createCar: kiritilmasa color "" va mileage null', async () => {
    const { service, tx } = setup();
    const res = await service.createCar('d-1', {
      model: 'Cobalt',
      year: 2021,
      plate: '01A123BC',
    } as any);
    expect(tx.car.create.mock.calls[0][0].data).toMatchObject({
      color: '',
      mileage: null,
    });
    expect(res).toMatchObject({ color: '', mileage: null });
  });

  it('updateCar: faqat yuborilgan maydon yangilanadi, audit yoziladi', async () => {
    const { service, prisma, tx } = setup();
    prisma.car.findFirst = vi.fn().mockResolvedValue(baseCar);
    const res = await service.updateCar('d-1', 'car-1', {
      mileage: 5000,
    } as any);
    expect(tx.car.update.mock.calls[0][0].data).toEqual({ mileage: 5000 });
    expect(res).toMatchObject({ color: '', mileage: 5000 });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tx.auditLog.create.mock.calls[0][0])).toContain(
      'mileage',
    );
  });

  it('updateCar: null/"" bilan tozalash; sotilgan mashinada ham ruxsat', async () => {
    const sold = { ...baseCar, status: 'SOLD', color: 'Oq', mileage: 100 };
    const { service, prisma, tx } = setup(sold);
    prisma.car.findFirst = vi.fn().mockResolvedValue(sold);
    const dto = await run(UpdateCarDto, { color: '', mileage: null });
    const res = await service.updateCar('d-1', 'car-1', dto);
    expect(tx.car.update.mock.calls[0][0].data).toEqual({
      color: '',
      mileage: null,
    });
    expect(res).toMatchObject({ color: '', mileage: null });
  });
});

describe('Avvalgi mashina (legacy) — rang va probeg', () => {
  it('car.create ga color/mileage uzatiladi, javobda car obyektida bor', async () => {
    const created: any = {};
    const prisma: any = {
      dealership: {
        findUnique: vi.fn().mockResolvedValue({ receiptCounter: 1 }),
        update: vi.fn().mockResolvedValue({ receiptCounter: 2 }),
      },
      car: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(async ({ data }: any) => {
          Object.assign(created, { id: 'car-l', ...data });
          return created;
        }),
      },
      sale: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: 'sale-l', carId: 'car-l' }),
        update: vi.fn().mockResolvedValue({}),
        findFirst: vi.fn(async () => ({
          id: 'sale-l',
          dealershipId: 'd-1',
          carId: 'car-l',
          isLegacy: true,
          type: 'CASH',
          saleDate: new Date('2023-01-15'),
          price: BigInt(9000),
          downPayment: BigInt(0),
          actualDownPayment: BigInt(0),
          months: 0,
          car: {
            id: 'car-l',
            model: created.model,
            year: created.year,
            plate: created.plate,
            color: created.color,
            mileage: created.mileage,
          },
          schedules: [],
          payments: [],
        })),
      },
      saleSchedule: {
        createMany: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      payment: {
        create: vi.fn(async () => ({ id: 'p-1' })),
        findMany: vi.fn().mockResolvedValue([]),
      },
      auditLog: { create: vi.fn() },
      $queryRaw: vi.fn().mockResolvedValue([]),
      $executeRaw: vi.fn().mockResolvedValue(1),
      carExpense: { groupBy: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (cb: any) => cb(prisma)),
    };
    const service = new SalesService(
      prisma,
      new SaleSummaryService(),
      { sendMulticast: vi.fn() } as any,
      {} as any,
    );
    const dto = await run(CreateLegacySaleDto, {
      car: {
        model: 'Cobalt',
        year: 2020,
        plate: '01A123BC',
        price: 9000,
        color: ' Kumush ',
        mileage: 150000,
      },
      sale: { buyer_name: 'Ali', sale_date: '2023-01-15', price: 9000, down_payment: 9000 },
    });
    const res: any = await service.createLegacySale('d-1', dto);
    expect(prisma.car.create.mock.calls[0][0].data).toMatchObject({
      color: 'Kumush',
      mileage: 150000,
    });
    expect(res.car).toMatchObject({ color: 'Kumush', mileage: 150000 });
  });
});
