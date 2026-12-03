import {
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Payment } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import type { SalesService } from './sales.service.js';
import { CreateLegacySaleDto } from './dto/create-legacy-sale.dto.js';
import {
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatReceiptNumber,
  normalizePlate,
  validatePassportNumber,
  validatePassportPinfl,
} from '../../common/helpers/format.helper.js';

/** Shu vaqt ichida aynan bir xil avvalgi sotuv qayta yuborilsa, ikkinchisi yaratilmaydi. */
export const LEGACY_DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

/** Avvalgi sotuvni saqlash uchun kerak bo'lgan vositalar (SalesService beradi). */
export type LegacySaleContext = {
  prisma: PrismaService;
  summaryService: SaleSummaryService;
} & Pick<
  SalesService,
  | 'prevOwnerSnapshot'
  | 'assertScheduleRows'
  | 'resolveLegacySchedule'
  | 'getSaleById'
>;

/**
 * POST /sales/legacy - Bitta soʻrovda avvalgi mashina, sotuv va toʻlovlarni saqlash
 */
export async function createLegacySale(
  ctx: LegacySaleContext,
  dealershipId: string,
  dto: CreateLegacySaleDto,
) {
  const todayStr = getTashkentToday();

  const carData = dto.car;
  const saleData = dto.sale;
  const rawSchedule = dto.schedule || [];

  // Validate sale date
  if (saleData.sale_date < '2023-01-01' || saleData.sale_date > todayStr) {
    throw new UnprocessableEntityException({
      code: 'INVALID_LEGACY_SALE_DATE',
      message:
        'Avvalgi sotuv sanasi 2023-01-01 dan bugungacha bo‘lishi kerak',
    });
  }

  if (
    carData.seller_phone &&
    carData.seller_phone.trim() !== '' &&
    !/^\+998\d{9}$/.test(carData.seller_phone.trim())
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_SELLER_PHONE',
      message:
        'Telefon raqami noto‘g‘ri (+998XXXXXXXXX formatida bo‘lishi kerak)',
    });
  }

  const price = Number(saleData.price);
  const downPayment = Number(saleData.down_payment || 0);

  if (downPayment > price) {
    throw new UnprocessableEntityException({
      code: 'INVALID_DOWN_PAYMENT',
      message: 'Boshlang‘ich to‘lov narxdan oshib ketishi mumkin emas',
    });
  }

  const isPlan = downPayment < price;
  const requestedMonths = Number(saleData.months || rawSchedule.length || 0);

  if (isPlan && (requestedMonths < 1 || requestedMonths > 120)) {
    throw new UnprocessableEntityException({
      code: 'INVALID_MONTHS',
      message: 'Qoldiq bor: nasiya muddati 1 dan 120 oygacha boʻlishi kerak',
    });
  }

  if (
    isPlan &&
    rawSchedule.length &&
    rawSchedule.length !== requestedMonths
  ) {
    throw new UnprocessableEntityException({
      code: 'SCHEDULE_LENGTH_MISMATCH',
      message: `Jadvaldagi oylar soni (${rawSchedule.length}) shartnoma muddatiga (${requestedMonths}) teng bo‘lishi kerak`,
    });
  }

  const schedule = isPlan
    ? ctx.resolveLegacySchedule(
        saleData.sale_date,
        saleData.first_due_date,
        requestedMonths,
        price - downPayment,
        rawSchedule,
      )
    : [];
  const months = schedule.length;

  if (isPlan) {
    ctx.assertScheduleRows(schedule);

    for (const item of schedule) {
      if (item.paid && item.due_date > todayStr) {
        throw new UnprocessableEntityException({
          code: 'FUTURE_PAID_MONTH',
          message: 'Kelajakdagi oyni to‘langan deb belgilab bo‘lmaydi',
        });
      }
    }
  }

  const saleDate = parseDateString(saleData.sale_date);
  const cleanPassportNumber = validatePassportNumber(
    saleData.passport_number,
  );
  const cleanPassportPinfl = validatePassportPinfl(saleData.passport_pinfl);
  const sellerPassport = validatePassportNumber(carData.seller_passport);
  const sellerPinfl = validatePassportPinfl(carData.seller_pinfl);

  const plateNormalized = normalizePlate(carData.plate);

  const result = await ctx.prisma.$transaction(async (tx) => {
    // 0. Ikki marta bosish / javobsiz so'rovning qayta yuborilishi: diler bo'yicha navbat (advisory lock),
    //    so'ng 2 daqiqa ichida aynan shu avvalgi sotuv yozilgan bo'lsa — yangisi yaratilmaydi, o'sha qaytariladi.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`legacy-sale:${dealershipId}`}))`;
    const [duplicate] = await tx.sale.findMany({
      where: {
        dealershipId,
        isLegacy: true,
        status: { not: 'CANCELLED' },
        buyerName: saleData.buyer_name,
        saleDate,
        price: BigInt(price),
        downPayment: BigInt(downPayment),
        car: { plateNormalized, deletedAt: null },
        updatedAt: { gte: new Date(Date.now() - LEGACY_DUPLICATE_WINDOW_MS) },
      },
      select: { id: true },
      take: 1,
    });
    if (duplicate) return { sale: duplicate };

    // 1. Create Car with status SOLD, createdAt = saleDate
    const car = await tx.car.create({
      data: {
        dealershipId,
        model: carData.model,
        year: carData.year,
        plate: carData.plate,
        plateNormalized,
        price: BigInt(carData.price || price),
        status: 'SOLD',
        sellerName: (carData.seller_name || '').trim(),
        sellerPhone: (carData.seller_phone || '').trim(),
        sellerPassport,
        sellerPinfl,
        color: (carData.color ?? '').trim(),
        mileage: carData.mileage ?? null,
        createdAt: saleDate,
      },
    });

    // 2. Create Sale
    const firstDueDate =
      isPlan && schedule.length > 0
        ? parseDateString(schedule[0].due_date)
        : saleData.first_due_date
          ? parseDateString(saleData.first_due_date)
          : null;

    const monthlyPayment =
      isPlan && schedule.length > 0 ? Number(schedule[0].amount) : 0;
    const lastPayment =
      isPlan && schedule.length > 0
        ? Number(schedule[schedule.length - 1].amount)
        : 0;
    const financed = schedule.reduce((sum, r) => sum + r.amount, 0);

    const sale = await tx.sale.create({
      data: {
        dealershipId,
        carId: car.id,
        ...ctx.prevOwnerSnapshot(car),
        buyerName: saleData.buyer_name,
        buyerPhone: saleData.buyer_phone || '',
        passportNumber: cleanPassportNumber,
        passportPinfl: cleanPassportPinfl,
        type: isPlan ? 'PLAN' : 'CASH',
        saleDate,
        price: BigInt(price),
        downPayment: BigInt(downPayment),
        actualDownPayment: BigInt(downPayment),
        months,
        firstDueDate,
        monthlyPayment: BigInt(monthlyPayment),
        lastPayment: BigInt(lastPayment),
        financed: BigInt(financed),
        currency: 'USD',
        note: saleData.note || '',
        status: 'ACTIVE',
        isLegacy: true,
        createdAt: saleDate,
      },
    });

    // 3. Create schedule rows if plan
    if (isPlan && schedule.length > 0) {
      await tx.saleSchedule.createMany({
        data: schedule.map((row, idx) => ({
          saleId: sale.id,
          number: idx + 1,
          dueDate: parseDateString(row.due_date),
          amount: BigInt(row.amount),
        })),
      });
    }

    // 4. Kvitansiya raqamlari bitta atomik oshirish bilan band qilinadi —
    //    bir vaqtdagi boshqa sotuv/to'lov bilan raqamlar to'qnashmaydi.
    const receiptsNeeded =
      (downPayment > 0 || !isPlan ? 1 : 0) +
      (isPlan ? schedule.filter((r) => r.paid).length : 0);
    const { receiptCounter: lastReceipt } = await tx.dealership.update({
      where: { id: dealershipId },
      data: { receiptCounter: { increment: receiptsNeeded } },
      select: { receiptCounter: true },
    });
    let receiptCounter = lastReceipt - receiptsNeeded;

    const createdPayments: Payment[] = [];

    if (downPayment > 0 || !isPlan) {
      receiptCounter++;
      const downAmt = isPlan ? downPayment : price;
      const downPay = await tx.payment.create({
        data: {
          dealershipId,
          saleId: sale.id,
          date: saleDate,
          amount: BigInt(downAmt),
          kind: isPlan ? 'DOWN' : 'CASH',
          method: 'CASH',
          note: isPlan ? 'Boshlang‘ich to‘lov' : 'To‘liq to‘lov',
          currency: 'USD',
          receiptNumber: formatReceiptNumber(receiptCounter),
          createdAt: saleDate,
        },
      });
      createdPayments.push(downPay);
    }

    // 5. Paid installment rows
    if (isPlan) {
      for (let i = 0; i < schedule.length; i++) {
        const item = schedule[i];
        if (item.paid) {
          receiptCounter++;
          const payDate = parseDateString(item.due_date);
          const installmentPay = await tx.payment.create({
            data: {
              dealershipId,
              saleId: sale.id,
              date: payDate,
              amount: BigInt(item.amount),
              kind: 'INSTALLMENT',
              method: 'CASH',
              note: `${i + 1}-oy (avvalgi)`,
              currency: 'USD',
              receiptNumber: formatReceiptNumber(receiptCounter),
              createdAt: payDate,
            },
          });
          createdPayments.push(installmentPay);
        }
      }
    }

    // Check if all schedule items paid or cash sale -> mark CLOSED
    const totalPaid = createdPayments.reduce(
      (s, p) => s + Number(p?.amount || 0),
      0,
    );
    if (totalPaid >= downPayment + financed || !isPlan) {
      await tx.sale.update({
        where: { id: sale.id },
        data: { status: 'CLOSED' },
      });
      sale.status = 'CLOSED';
    }

    // Audit log
    await tx.auditLog.create({
      data: {
        dealershipId,
        action: 'sale.create_legacy',
        entity: 'sale',
        entityId: sale.id,
        payload: {
          car_id: car.id,
          buyer_name: sale.buyerName,
          price,
          type: sale.type,
          is_legacy: true,
        },
      },
    });

    return { sale };
  });

  return ctx.getSaleById(dealershipId, result.sale.id);
}
