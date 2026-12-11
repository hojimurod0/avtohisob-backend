/**
 * M-1: sotuvni bekor qilish — to'lovlar tarixi saqlanadi, mijozga qaytarilgan summa sotuvda yoziladi.
 *
 *  - to'lovlar void qilinmaydi (o'tgan oylar kassasi o'zgarmaydi);
 *  - qaytarilgan summa (0 … jami to'langan) — bekor qilingan kuni kassadan chiqim;
 *  - ushlab qolingan = to'langan − qaytarilgan — bekor qilingan sotuvning daromadi (shu kuni);
 *  - bekor qilingan sotuvda qoldiq qarz va kechikish yo'q;
 *  - oddiy sotuvda mashina omborga qaytadi;
 *  - avvalgi (legacy) sotuvni bekor qilish — kiritish xatosini tuzatish (O-1): to'lovlari void (avvalgidek),
 *    qaytarish yozilmaydi, mashina yashiriladi — yillar oldin sotilgan mashina bugungi omborga qaytmasin.
 * Eski bekor qilingan sotuvlarda `refund_amount` NULL, to'lovlari void — ular avvalgidek qoladi.
 */
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Sale } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../../common/helpers/staff-access.helper.js';
import { isSpecialPlate } from '../../common/helpers/format.helper.js';
import {
  formatDateString,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import type { SaleSummary } from '../../common/services/sale-summary.service.js';

export interface CancelSaleInput {
  reason: string;
  /** Berilmasa — to'langanining hammasi qaytarilgan. */
  refundAmount?: number;
}

/** Bekor qilinmagan to'lovlar yig'indisi (shartnoma valyutasida) — summary'dagi `paid` bilan bir xil qoida. */
export function paidOf(
  payments: Array<{ amount: bigint | number; contractAmount?: bigint | number | null; isVoided?: boolean }>,
) {
  let sum = 0;
  for (const p of payments) if (!p.isVoided) sum += Number(p.contractAmount ?? p.amount);
  return sum;
}

/** Qaytarilgan summani tekshiradi: 0 … to'langan; berilmasa — to'langanining hammasi. */
export function resolveRefund(paid: number, refund: number | undefined) {
  if (refund === undefined || refund === null) return paid;
  if (!Number.isFinite(refund) || refund < 0 || !Number.isInteger(refund)) {
    throw new BadRequestException({
      code: 'INVALID_REFUND_AMOUNT',
      message: 'Qaytarilgan summa 0 dan kam boʻlmagan butun son boʻlishi kerak',
    });
  }
  if (refund > paid) {
    throw new BadRequestException({
      code: 'REFUND_EXCEEDS_PAID',
      message: `Qaytarilgan summa toʻlangan summadan (${paid}) oshmasligi kerak`,
    });
  }
  return refund;
}

export async function cancelSale(
  prisma: PrismaService,
  dealershipId: string,
  id: string,
  input: CancelSaleInput,
  actor?: Actor,
) {
  const sale = await prisma.sale.findFirst({ where: { id, dealershipId } });
  if (!sale) {
    throw new NotFoundException({ code: 'SALE_NOT_FOUND', message: 'Maʼlumot topilmadi' });
  }
  if (String(sale.status).toUpperCase() === 'CANCELLED') {
    throw new ConflictException({
      code: 'SALE_ALREADY_CANCELLED',
      message: 'Sotuv allaqachon bekor qilingan',
    });
  }

  const refundDay = getTashkentToday();
  return prisma.$transaction(async (tx) => {
    // To'lov qabul qilish bilan bir navbat (createPayment ham shu qatorni qulflaydi):
    // "to'langan" o'qilgandan keyin yangi to'lov kirib qolmasin.
    await tx.$queryRaw`SELECT id FROM "sales" WHERE id = ${id} FOR UPDATE`;
    const payments = await tx.payment.findMany({
      where: { saleId: id, dealershipId, isVoided: false },
      select: { amount: true, contractAmount: true, isVoided: true },
    });
    const paid = paidOf(payments);
    const legacy = Boolean(sale.isLegacy);
    // Avvalgi sotuv — tuzatish: qaytarish yo'q, to'lovlar void; oddiy sotuv — qaytarish yoziladi.
    const refund = legacy ? null : resolveRefund(paid, input.refundAmount);
    const kept = refund === null ? 0 : paid - refund;

    // Shartli yozuv: bir vaqtda kelgan ikkinchi "bekor qilish" hech narsani o'zgartirmaydi.
    const cancelled = await tx.sale.updateMany({
      where: { id, dealershipId, status: { not: 'CANCELLED' } },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        refundAmount: refund === null ? null : BigInt(refund),
        refundDate: refund === null ? null : parseDateString(refundDay),
        refundByUserId: actor?.userId ?? null,
        refundByName: actor?.name ?? null,
        cancelReason: input.reason.slice(0, 255),
        // Bekor qilingan sotuvning ochiq qarz havolasi ham o'chadi (F3).
        publicToken: null,
        publicTokenAt: null,
        passportPhoto: '',
        passportPhotoBack: '',
      },
    });
    if (cancelled.count === 0) {
      throw new ConflictException({
        code: 'SALE_ALREADY_CANCELLED',
        message: 'Sotuv allaqachon bekor qilingan',
      });
    }

    if (legacy) {
      await tx.payment.updateMany({
        where: { saleId: id, isVoided: false },
        data: {
          isVoided: true,
          voidReason: `Avvalgi sotuv bekor qilindi (${input.reason})`,
          voidedAt: new Date(),
        },
      });
    }

    // Y-6: oddiy sotuvda mashina omborga qaytadi — shu raqamli boshqa mashina orada omborga qo'shilgan bo'lmasin.
    if (!legacy) {
      const car = await tx.car.findUnique({
        where: { id: sale.carId },
        select: { plateNormalized: true },
      });
      if (car && !isSpecialPlate(car.plateNormalized)) {
        const dup = await tx.car.findFirst({
          where: {
            dealershipId,
            plateNormalized: car.plateNormalized,
            status: 'STOCK',
            deletedAt: null,
            id: { not: sale.carId },
          },
          select: { id: true },
        });
        if (dup) {
          throw new ConflictException({
            code: 'CAR_ALREADY_IN_STOCK',
            message:
              'Bu davlat raqamli mashina hozir omborda bor — avval uni oʻchiring yoki raqamini tuzating, keyin sotuvni bekor qiling',
          });
        }
      }
    }

    // Oddiy sotuv — mashina omborga; avvalgi sotuv — mashina yashiriladi (O-1).
    await tx.car.update({
      where: { id: sale.carId },
      data: legacy ? { deletedAt: new Date() } : { status: 'STOCK' },
    });

    await tx.auditLog.create({
      data: {
        dealershipId,
        action: 'sale.cancel',
        entity: 'sale',
        entityId: id,
        payload: {
          reason: input.reason,
          paid,
          refund_amount: refund,
          kept_amount: kept,
          refund_date: refund === null ? null : refundDay,
          by: actor ? { user_id: actor.userId, name: actor.name } : null,
          legacy,
        },
      },
    });

    return { paid, refund, kept, refundDate: refund === null ? null : refundDay, legacy };
  });
}

/** Sotuv javobidagi `cancel` bloki: faqat bekor qilinganlarda; eski bekor qilishda `refund_amount` null. */
export function formatCancel(
  sale: Pick<
    Sale,
    'status' | 'cancelledAt' | 'refundAmount' | 'refundDate' | 'refundByName' | 'cancelReason'
  >,
  paid: number,
) {
  if (String(sale.status).toUpperCase() !== 'CANCELLED') return null;
  const refund = sale.refundAmount !== null && sale.refundAmount !== undefined
    ? Number(sale.refundAmount)
    : null;
  return {
    cancelled_at: sale.cancelledAt ? sale.cancelledAt.toISOString() : null,
    reason: sale.cancelReason ?? '',
    refund_amount: refund,
    refund_date: sale.refundDate ? formatDateString(sale.refundDate) : null,
    // Eski bekor qilishda to'lovlar void — ushlab qolingan 0.
    kept_amount: refund === null ? 0 : Math.max(0, paid - refund),
    by: sale.refundByName ?? null,
  };
}

/** Bekor qilingan sotuvda qoldiq qarz, kechikish va "keyingi to'lov" yo'q. */
export function cancelledSummary(summary: SaleSummary): SaleSummary {
  return {
    ...summary,
    remaining: 0,
    overdue_amount: 0,
    overdue_days: 0,
    is_overdue: false,
    next: null,
    down_payment_left: 0,
    schedule: summary.schedule.map((item) =>
      item.state === 'overdue'
        ? { ...item, state: item.covered > 0 ? 'partial' : 'upcoming' }
        : item,
    ),
  };
}
