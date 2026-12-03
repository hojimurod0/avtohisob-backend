import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { join } from 'path';
import {
  isCalendarDate,
  isCalendarMonth,
} from './decorators/calendar-date.decorator.js';
import { mapPrismaError } from './filters/prisma-error.mapper.js';
import {
  isPathInside,
  overlapsPrivateUploads,
} from './helpers/upload-paths.helper.js';
import { CreatePaymentDto } from '../modules/payments/dto/create-payment.dto.js';
import { GetPaymentsDto } from '../modules/payments/dto/get-payments.dto.js';
import { CreateSaleDto } from '../modules/sales/dto/create-sale.dto.js';
import { ReportMonthQueryDto } from '../modules/reports/dto/report-query.dto.js';

const errorsOf = async <T extends object>(cls: new () => T, body: object) =>
  (await validate(plainToInstance(cls, body))).map((e) => e.property);

describe('Sana tekshiruvi (500 o‘rniga 400)', () => {
  it('haqiqiy kalendar sanalarini qabul qiladi', () => {
    expect(isCalendarDate('2026-02-28')).toBe(true);
    expect(isCalendarDate('2024-02-29')).toBe(true); // kabisa yili
    expect(isCalendarDate('2026-12-31')).toBe(true);
  });

  it('mavjud bo‘lmagan yoki noto‘g‘ri formatdagi sanani rad etadi', () => {
    for (const bad of [
      '2026-02-30',
      '2025-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-1-5',
      'abc',
      '',
      '2026-11-30T10:00:00Z',
    ]) {
      expect(isCalendarDate(bad)).toBe(false);
    }
    expect(isCalendarDate(20261130)).toBe(false);
  });

  it('oy formati YYYY-MM', () => {
    expect(isCalendarMonth('2026-11')).toBe(true);
    expect(isCalendarMonth('2026-13')).toBe(false);
    expect(isCalendarMonth('2026-1')).toBe(false);
  });

  it('to‘lov sanasi 2026-02-30 bo‘lsa DTO xato beradi', async () => {
    expect(
      await errorsOf(CreatePaymentDto, { amount: 10, date: '2026-02-30' }),
    ).toContain('date');
    expect(
      await errorsOf(CreatePaymentDto, { amount: 10, date: '2026-02-28' }),
    ).not.toContain('date');
  });

  it('ixtiyoriy first_due_date / from / to bo‘sh satr bo‘lsa — avvalgidek qabul qilinadi', async () => {
    const base = {
      car_id: 'c',
      buyer_name: 'A',
      type: 'plan',
      sale_date: '2026-01-10',
      price: 100,
    };
    expect(
      await errorsOf(CreateSaleDto, { ...base, first_due_date: '' }),
    ).not.toContain('first_due_date');
    expect(
      await errorsOf(CreateSaleDto, { ...base, first_due_date: '2026-02-31' }),
    ).toContain('first_due_date');
    expect(
      await errorsOf(CreateSaleDto, { ...base, sale_date: '2026-02-31' }),
    ).toContain('sale_date');
    expect(
      await errorsOf(GetPaymentsDto, { from: '', to: '2026-12-31' }),
    ).toEqual([]);
    expect(await errorsOf(GetPaymentsDto, { from: 'kecha' })).toContain('from');
  });

  it('hisobot oyi va rejimi tekshiriladi', async () => {
    expect(
      await errorsOf(ReportMonthQueryDto, { month: '2026-11', mode: 'left' }),
    ).toEqual([]);
    expect(await errorsOf(ReportMonthQueryDto, { month: 'noyabr' })).toContain(
      'month',
    );
    expect(await errorsOf(ReportMonthQueryDto, { mode: 'all' })).toContain(
      'mode',
    );
  });
});

describe('Prisma xatolari tushunarli javobga aylanadi', () => {
  const prismaError = (code: string) =>
    Object.assign(new Error('x'), {
      name: 'PrismaClientKnownRequestError',
      code,
    });

  it('P2002 → 409, P2025 → 404', () => {
    expect(mapPrismaError(prismaError('P2002'))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    expect(mapPrismaError(prismaError('P2025'))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('boshqa xatolar o‘zgarmaydi (500 bo‘lib qoladi)', () => {
    expect(mapPrismaError(prismaError('P1001'))).toBeNull();
    expect(mapPrismaError(new Error('boshqa'))).toBeNull();
    expect(mapPrismaError(null)).toBeNull();
  });
});

describe('Ochiq /uploads/ maxfiy rasmlar papkasi bilan ustma-ust tushmaydi', () => {
  const root = join(process.cwd(), 'x');

  it('papka ichidaligini to‘g‘ri aniqlaydi', () => {
    expect(
      isPathInside(join(root, 'uploads', 'd1'), join(root, 'uploads')),
    ).toBe(true);
    expect(isPathInside(join(root, 'uploads'), join(root, 'uploads'))).toBe(
      true,
    );
    expect(isPathInside(join(root, 'uploads-2'), join(root, 'uploads'))).toBe(
      false,
    );
    expect(isPathInside(join(root, 'storage'), join(root, 'uploads'))).toBe(
      false,
    );
  });

  it('UPLOAD_DIR=./uploads bo‘lsa — ustma-ust (pasportlar ochiq qolardi)', () => {
    expect(
      overlapsPrivateUploads(join(root, 'uploads'), join(root, 'uploads')),
    ).toBe(true);
    expect(
      overlapsPrivateUploads(
        join(root, 'uploads'),
        join(root, 'uploads', 'passports'),
      ),
    ).toBe(true);
    expect(
      overlapsPrivateUploads(
        join(root, 'uploads'),
        join(root, 'storage', 'passports'),
      ),
    ).toBe(false);
  });
});
