import type { Actor } from '../../common/helpers/staff-access.helper.js';
import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Car, Payment, PaymentKind, Sale, SaleType } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
import type { SalesService } from './sales.service.js';
import type { CreateSaleDto } from './dto/create-sale.dto.js';
import {
  addMonthsClamped,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatReceiptNumber,
  validatePassportNumber,
  validatePassportPinfl,
} from '../../common/helpers/format.helper.js';
import { prevOwnerSnapshot } from './sales-format.js';
import {
  assertPlanTerms,
  calculatePlan,
  readSaleTerms,
  validateCustomSchedule,
} from './sales-schedule.js';

/** Yangi sotuvni saqlash uchun kerak bo'lgan vositalar (SalesService beradi). */
export type CreateSaleContext = {
  prisma: PrismaService;
  summaryService: SaleSummaryService;
  firebase: FirebaseService;
  /** Kim kiritgani (egasi yoki xodim). */
  actor?: Actor;
} & Pick<SalesService, 'getSaleById'>;

/** Avvalgi sotuv sanasi 2023-01-01..bugun, birinchi to'lov esa sotuvdan keyingi 3 oy ichida. */
function assertLegacyDates(dto: CreateSaleDto, todayStr: string) {
  if (dto.sale_date < '2023-01-01' || dto.sale_date > todayStr) {
    throw new UnprocessableEntityException({
      code: 'INVALID_LEGACY_SALE_DATE',
      message: 'Avvalgi sotuv sanasi 2023-01-01 dan bugungacha bo‘lishi kerak',
    });
  }
  if (dto.first_due_date) {
    if (dto.first_due_date <= dto.sale_date) {
      throw new UnprocessableEntityException({
        code: 'FIRST_DUE_DATE_BEFORE_SALE',
        message: 'Birinchi to‘lov sanasi sotuv kunidan keyin bo‘lishi kerak',
      });
    }
    const maxFirstDue = addMonthsClamped(dto.sale_date, 3);
    if (dto.first_due_date > maxFirstDue) {
      throw new UnprocessableEntityException({
        code: 'FIRST_DUE_DATE_TOO_FAR',
        message:
          'Birinchi to‘lov sanasi sotuv kunidan 3 oy ichida bo‘lishi kerak',
      });
    }
  }
}

/** Sana va summalar bir-biriga zid bo'lmasin: aks holda qarz, jadval va kechikish noto'g'ri chiqadi. */
function assertSaleDates(
  dto: CreateSaleDto,
  todayStr: string,
  isPlan: boolean,
  downPayment: number,
) {
  if (dto.sale_date > todayStr) {
    throw new UnprocessableEntityException({
      code: 'SALE_DATE_IN_FUTURE',
      message: 'Sotuv sanasi kelajakda boʻlishi mumkin emas',
    });
  }
  if (isPlan) {
    const actualDown = dto.actual_down_payment;
    if (
      actualDown !== null &&
      actualDown !== undefined &&
      Number(actualDown) > downPayment
    ) {
      throw new UnprocessableEntityException({
        code: 'ACTUAL_DOWN_EXCEEDS_DOWN',
        message:
          'Amalda olingan boshlangʻich toʻlov kelishilganidan koʻp boʻlishi mumkin emas',
      });
    }
    // Birinchi to'lov sanasi: alohida berilgan yoki qo'lda kiritilgan jadvalning birinchi oyi.
    const firstDue = dto.first_due_date || dto.schedule?.[0]?.due_date;
    if (firstDue && firstDue < dto.sale_date) {
      throw new UnprocessableEntityException({
        code: 'FIRST_DUE_DATE_BEFORE_SALE',
        message:
          'Birinchi toʻlov sanasi sotuv sanasidan oldin boʻlishi mumkin emas',
      });
    }
  }
}

/**
 * 5.2. POST /sales (Transaction)
 */
export async function createSale(
  ctx: CreateSaleContext,
  dealershipId: string,
  dto: CreateSaleDto,
) {
  const terms = readSaleTerms(dto);
  const { isPlan, price, downPayment, months } = terms;
  const todayStr = getTashkentToday();
  const isLegacy = Boolean(dto.is_legacy);

  if (isLegacy) {
    assertLegacyDates(dto, todayStr);
  }

  if (dto.schedule && dto.schedule.length > 0) {
    validateCustomSchedule(
      isPlan,
      price,
      downPayment,
      months,
      dto.first_due_date,
      dto.schedule,
    );
  }

  assertPlanTerms(terms);
  assertSaleDates(dto, todayStr, isPlan, downPayment);

  const planCalc = calculatePlan(ctx.summaryService, terms, dto.schedule);

  const passportNumber = validatePassportNumber(dto.passport_number);
  const passportPinfl = validatePassportPinfl(dto.passport_pinfl);

  const saleDate = parseDateString(dto.sale_date);
  const firstDueDate = dto.first_due_date
    ? parseDateString(dto.first_due_date)
    : null;

  // Transaction execution
  const result = await ctx.prisma.$transaction(async (tx) => {
    // Step 1: Atomic status update on car
    const carUpdate = await tx.car.updateMany({
      where: {
        id: dto.car_id,
        dealershipId,
        status: 'STOCK',
        deletedAt: null,
      },
      data: { status: 'SOLD' },
    });

    if (carUpdate.count === 0) {
      const exists = await tx.car.findFirst({
        where: { id: dto.car_id, dealershipId, deletedAt: null },
        select: { id: true },
      });
      if (!exists) {
        throw new NotFoundException({
          code: 'CAR_NOT_FOUND',
          message: 'Mashina topilmadi',
        });
      }
      throw new ConflictException({
        code: 'CAR_ALREADY_SOLD',
        message: 'Bu mashina allaqachon sotilgan',
      });
    }

    // Step 2: Create Sale
    const owner = await tx.car.findUniqueOrThrow({
      where: { id: dto.car_id },
      select: {
        sellerName: true,
        sellerPhone: true,
        sellerPassport: true,
        sellerPinfl: true,
      },
    });
    const saleType: SaleType = isPlan ? 'PLAN' : 'CASH';
    const sale = await tx.sale.create({
      data: {
        dealershipId,
        carId: dto.car_id,
        createdByUserId: ctx.actor?.userId ?? null,
        createdByName: ctx.actor?.name ?? null,
        ...prevOwnerSnapshot(owner),
        buyerName: dto.buyer_name,
        buyerPhone: dto.buyer_phone || '',
        passportNumber,
        passportPinfl,
        passportPhoto:
          (dto as CreateSaleDto & { passport_photo?: string }).passport_photo ||
          '',
        type: saleType,
        saleDate,
        price: BigInt(price),
        downPayment: BigInt(downPayment),
        actualDownPayment:
          dto.actual_down_payment !== undefined &&
          dto.actual_down_payment !== null
            ? BigInt(dto.actual_down_payment)
            : null,
        months,
        firstDueDate,
        ratePercent: 0,
        monthlyPayment: BigInt(planCalc.monthlyPayment),
        lastPayment: BigInt(planCalc.lastPayment),
        financed: BigInt(planCalc.financed),
        currency: 'USD',
        note: dto.note || '',
        // Naqd sotuv shu zahoti to'liq to'lanadi — shartnoma darhol yopiladi.
        status: isPlan ? 'ACTIVE' : 'CLOSED',
        isLegacy,
      },
      include: { car: true },
    });

    if (isPlan && dto.schedule && dto.schedule.length > 0) {
      await tx.saleSchedule.createMany({
        data: dto.schedule.map((row, idx) => ({
          saleId: sale.id,
          number: idx + 1,
          dueDate: parseDateString(row.due_date),
          amount: BigInt(row.amount),
        })),
      });
    }

    // Step 3: Create initial payment if needed
    let initialPayment: Payment | null = null;
    if (!isPlan || downPayment > 0) {
      const paymentAmount = !isPlan
        ? price
        : Number(dto.actual_down_payment ?? downPayment);

      if (paymentAmount > 0) {
        // Atomic receipt counter increment
        const dealership = await tx.dealership.update({
          where: { id: dealershipId },
          data: { receiptCounter: { increment: 1 } },
        });

        const receiptNumber = formatReceiptNumber(dealership.receiptCounter);
        const kind: PaymentKind = !isPlan ? 'CASH' : 'DOWN';

        initialPayment = await tx.payment.create({
          data: {
            dealershipId,
            saleId: sale.id,
            date: saleDate,
            amount: BigInt(paymentAmount),
            kind,
            method: 'CASH',
            receiptNumber,
            createdByUserId: ctx.actor?.userId ?? null,
            createdByName: ctx.actor?.name ?? null,
          },
        });
      }
    }

    // Step 4: Audit log
    await tx.auditLog.create({
      data: {
        dealershipId,
        action: 'sale.create',
        entity: 'sale',
        entityId: sale.id,
        payload: {
          car_id: dto.car_id,
          buyer_name: dto.buyer_name,
          price,
          type: dto.type,
        },
      },
    });

    return { sale, initialPayment };
  });

  // Step 5: Send Push Notification asynchronously (skip for legacy)
  if (!isLegacy) {
    sendSaleCreatedPush(ctx, dealershipId, result.sale).catch(() => null);
  }

  return ctx.getSaleById(dealershipId, result.sale.id);
}

/** Diler qurilmalariga "Yangi sotuv" push-xabari va bildirishnoma yozuvi. */
async function sendSaleCreatedPush(
  { prisma, firebase }: CreateSaleContext,
  dealershipId: string,
  sale: Sale & { car?: Car | null },
) {
  const devices = await prisma.deviceToken.findMany({
    where: {
      dealershipId,
    },
  });

  const tokens = devices.map((d) => d.token);

  const carModel = sale.car?.model || 'Mashina';
  const typeLabel =
    String(sale.type).toLowerCase() === 'plan'
      ? `Nasiya ${sale.months} oy`
      : 'Naqd';

  const title = 'Yangi sotuv';
  const body = `${carModel} — ${sale.buyerName}, ${typeLabel}`;

  const invalidTokens: string[] =
    tokens.length === 0
      ? []
      : await firebase.sendMulticast(tokens, title, body, {
          type: 'sale_created',
          screen: 'contract',
          sale_id: String(sale.id),
        });

  if (invalidTokens.length > 0) {
    await prisma.deviceToken.deleteMany({
      where: { token: { in: invalidTokens } },
    });
  }

  await prisma.notification.create({
    data: {
      dealershipId,
      type: 'sale_created',
      title,
      body,
      data: { sale_id: sale.id, screen: 'contract' },
    },
  });
}
