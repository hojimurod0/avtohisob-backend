import type { Actor } from '../../common/helpers/staff-access.helper.js';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PaymentMethod } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
import type { CreatePaymentDto } from './dto/create-payment.dto.js';
import { parseDateString } from '../../common/helpers/tashkent-date.helper.js';
import {
  formatPaymentItem,
  formatReceiptNumber,
} from '../../common/helpers/format.helper.js';
import { sendPaymentReceivedPush } from './payments-push.js';
import { assertPaymentDate } from './payments-format.js';

/** To'lov qabul qilish uchun vositalar (PaymentsService beradi). */
export type CreatePaymentContext = {
  prisma: PrismaService;
  summaryService: SaleSummaryService;
  firebase: FirebaseService;
  /** Kim kiritgani (egasi yoki xodim). */
  actor?: Actor;
};

/**
 * POST /sales/:id/payments — oylik to'lovni qabul qilish.
 * Idempotency-Key bilan qayta yuborilgan so'rov yangi to'lov yaratmaydi, avvalgisini qaytaradi.
 */
export async function createPayment(
  ctx: CreatePaymentContext,
  dealershipId: string,
  saleId: string,
  dto: CreatePaymentDto,
  idempotencyKey?: string,
  callerDeviceToken?: string,
) {
  if (!dto.amount || dto.amount <= 0) {
    throw new BadRequestException({
      code: 'INVALID_AMOUNT',
      message: 'To‘lov summasi 0 dan katta bo‘lishi kerak',
    });
  }

  const sale = await ctx.prisma.sale.findFirst({
    where: { id: saleId, dealershipId },
    include: {
      payments: true,
      car: true,
      schedules: { orderBy: { number: 'asc' } },
    },
  });

  if (!sale) {
    throw new NotFoundException({
      code: 'SALE_NOT_FOUND',
      message: 'Maʼlumot topilmadi',
    });
  }

  const trimmedKey = idempotencyKey?.trim() || null;
  if (trimmedKey) {
    const since24HoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const existingPayment = await ctx.prisma.payment.findFirst({
      where: {
        dealershipId,
        saleId,
        idempotencyKey: trimmedKey,
        createdAt: { gte: since24HoursAgo },
      },
    });

    if (existingPayment) {
      const currentSummary = ctx.summaryService.calculateSaleSummary(
        sale,
        sale.payments,
      );

      return {
        payment: formatPaymentItem(existingPayment),
        summary: currentSummary,
      };
    }
  }

  if (String(sale.status).toUpperCase() !== 'ACTIVE') {
    throw new ConflictException({
      code: 'SALE_NOT_ACTIVE',
      message: 'Faqat faol shartnomaga toʻlov qabul qilish mumkin',
    });
  }

  const currentSummary = ctx.summaryService.calculateSaleSummary(
    sale,
    sale.payments,
  );

  if (dto.amount > currentSummary.remaining) {
    throw new UnprocessableEntityException({
      code: 'AMOUNT_EXCEEDS_REMAINING',
      message: 'Qoldiq qarzdan koʻp summa kiritildi',
    });
  }

  assertPaymentDate(dto.date, sale);

  const paymentDate = parseDateString(dto.date);
  const methodUpper = (dto.method?.toUpperCase() || 'CASH') as PaymentMethod;

  const result = await ctx.prisma.$transaction(async (tx) => {
    // 0. Shu shartnoma bo'yicha to'lovlar navbat bilan yoziladi (qator qulfi): bir vaqtda kelgan ikki so'rov
    //    (ikki qurilma yoki javobsiz qolgan so'rovning qayta yuborilishi) eski qoldiqni ko'rib, qarzdan ortiq
    //    yoki bir xil Idempotency-Key bilan ikki marta yozib yubormasin. Tekshiruvlar qulf ostida qaytariladi.
    await tx.$queryRaw`SELECT id FROM "sales" WHERE id = ${saleId} FOR UPDATE`;

    if (trimmedKey) {
      const duplicate = await tx.payment.findFirst({
        where: {
          dealershipId,
          saleId,
          idempotencyKey: trimmedKey,
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
      });
      if (duplicate)
        return { payment: duplicate, duplicate: true, payments: null };
    }

    const locked = await tx.sale.findUniqueOrThrow({
      where: { id: saleId },
      include: { payments: true, schedules: { orderBy: { number: 'asc' } } },
    });
    if (String(locked.status).toUpperCase() !== 'ACTIVE') {
      throw new ConflictException({
        code: 'SALE_NOT_ACTIVE',
        message: 'Faqat faol shartnomaga toʻlov qabul qilish mumkin',
      });
    }
    const lockedSummary = ctx.summaryService.calculateSaleSummary(
      locked,
      locked.payments,
    );
    if (dto.amount > lockedSummary.remaining) {
      throw new UnprocessableEntityException({
        code: 'AMOUNT_EXCEEDS_REMAINING',
        message: 'Qoldiq qarzdan koʻp summa kiritildi',
      });
    }

    // 1. Increment receipt counter
    const dealership = await tx.dealership.update({
      where: { id: dealershipId },
      data: { receiptCounter: { increment: 1 } },
    });

    const receiptNumber = formatReceiptNumber(dealership.receiptCounter);

    // 2. Create payment
    const payment = await tx.payment.create({
      data: {
        dealershipId,
        saleId,
        date: paymentDate,
        amount: BigInt(dto.amount),
        kind: 'INSTALLMENT',
        method: methodUpper,
        note: dto.note || '',
        receiptNumber,
        idempotencyKey: trimmedKey,
        createdByUserId: ctx.actor?.userId ?? null,
        createdByName: ctx.actor?.name ?? null,
      },
    });

    // 3. Check if sale is fully paid
    const newPaid = lockedSummary.paid + dto.amount;
    const newRemaining = Math.max(0, lockedSummary.total - newPaid);

    if (newRemaining === 0) {
      await tx.sale.update({
        where: { id: saleId },
        data: { status: 'CLOSED' },
      });
    }

    // 4. Audit log
    await tx.auditLog.create({
      data: {
        dealershipId,
        action: 'payment.create',
        entity: 'payment',
        entityId: payment.id,
        payload: {
          sale_id: saleId,
          amount: dto.amount,
          method: dto.method,
        },
      },
    });

    return {
      payment,
      duplicate: false,
      payments: [...locked.payments, payment],
    };
  });

  // Bir xil Idempotency-Key bilan parallel kelgan so'rov: ikkinchi to'lov yaratilmadi, birinchisi qaytariladi.
  if (result.duplicate) {
    const fresh = await ctx.prisma.sale.findUniqueOrThrow({
      where: { id: saleId },
      include: { payments: true, schedules: { orderBy: { number: 'asc' } } },
    });
    return {
      payment: formatPaymentItem(result.payment),
      summary: ctx.summaryService.calculateSaleSummary(fresh, fresh.payments),
    };
  }

  // 5. Send push notification asynchronously
  const excludeToken = callerDeviceToken || dto.device_token;

  // 5. Recalculate summary with new payment
  const allPayments = result.payments ?? [...sale.payments, result.payment];

  const updatedSummary = ctx.summaryService.calculateSaleSummary(
    sale,
    allPayments,
  );

  // 6. Send push notification in background (skip for legacy / past-dated payments)
  const isPastDatedLegacy = Boolean(sale.isLegacy);
  if (!isPastDatedLegacy) {
    sendPaymentReceivedPush(
      ctx,
      dealershipId,
      sale,
      dto.amount,
      dto.method,
      result.payment,
      excludeToken,
      updatedSummary,
    ).catch(() => null);
  }

  return {
    payment: formatPaymentItem(result.payment),
    summary: updatedSummary,
  };
}
