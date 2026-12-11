import type { Actor } from '../../common/helpers/staff-access.helper.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { VoidPaymentDto } from './dto/void-payment.dto.js';
import { GetPaymentsDto } from './dto/get-payments.dto.js';
import {
  parsePagination,
  buildPaginatedResult,
} from '../../common/helpers/pagination.helper.js';
import { formatPaymentItem } from '../../common/helpers/format.helper.js';
import { createPayment } from './payments-create.js';
import {
  sendPaymentVoidedPush,
  type PaymentPushContext,
} from './payments-push.js';
import {
  buildPaymentsWhere,
  formatPaymentListItem,
  formatReceipt,
} from './payments-format.js';

/**
 * To'lovlar: ko'rish, bekor qilish, ro'yxat va kvitansiya.
 * To'lov qabul qilish `payments-create`, push-xabarlar `payments-push`,
 * sana tekshiruvi va javob formatlari `payments-format` faylida.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
    private readonly firebase: FirebaseService,
  ) {}

  private get pushContext(): PaymentPushContext {
    return { prisma: this.prisma, firebase: this.firebase };
  }

  async getSalePayments(dealershipId: string, saleId: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, dealershipId },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const payments = await this.prisma.payment.findMany({
      where: { saleId, dealershipId },
      orderBy: { createdAt: 'desc' },
    });

    return payments.map(formatPaymentItem);
  }

  async previewPayment(dealershipId: string, saleId: string, amount: number) {
    if (!amount || amount <= 0) {
      throw new BadRequestException({
        code: 'INVALID_AMOUNT',
        message: 'To‘lov summasi 0 dan katta bo‘lishi kerak',
      });
    }

    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, dealershipId },
      include: { payments: true, schedules: { orderBy: { number: 'asc' } } },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    return this.summaryService.previewPaymentAllocation(
      sale,
      sale.payments,
      amount,
    );
  }

  async createPayment(
    dealershipId: string,
    saleId: string,
    dto: CreatePaymentDto,
    idempotencyKey?: string,
    callerDeviceToken?: string,
    actor?: Actor,
  ) {
    return createPayment(
      {
        prisma: this.prisma,
        summaryService: this.summaryService,
        firebase: this.firebase,
        actor,
      },
      dealershipId,
      saleId,
      dto,
      idempotencyKey,
      callerDeviceToken,
    );
  }

  async voidPayment(
    dealershipId: string,
    paymentId: string,
    dto: VoidPaymentDto,
  ) {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, dealershipId },
      include: { sale: true },
    });

    if (!payment) {
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'To‘lov topilmadi',
      });
    }

    if (payment.isVoided) {
      throw new ConflictException({
        code: 'PAYMENT_ALREADY_VOIDED',
        message: 'To‘lov allaqachon bekor qilingan',
      });
    }

    // M-1: bekor qilingan sotuvning to'lovlari tarix (qaytarilgan/ushlab qolingan shulardan hisoblanadi).
    if (String(payment.sale?.status).toUpperCase() === 'CANCELLED') {
      throw new ConflictException({
        code: 'SALE_CANCELLED',
        message: 'Sotuv bekor qilingan — uning toʻlovlarini oʻzgartirib boʻlmaydi',
      });
    }

    if (String(payment.kind).toUpperCase() !== 'INSTALLMENT') {
      throw new BadRequestException({
        code: 'CANNOT_VOID_INITIAL_PAYMENT',
        message: 'Faqat oylik to‘lovlarni bekor qilish mumkin',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // Shartnoma qatori qulflanadi (createPayment bilan bir xil navbat): bir vaqtda kelgan to'lov
      // eski qoldiqni ko'rib, qarzi bor shartnomani CLOSED qilib qo'ymasin (L-3).
      await tx.$queryRaw`SELECT id FROM "sales" WHERE id = ${payment.saleId} FOR UPDATE`;

      // Shartli yozuv: bir vaqtda kelgan ikkinchi "bekor qilish" to'lovni qayta bekor qilmaydi.
      const voided = await tx.payment.updateMany({
        where: { id: paymentId, dealershipId, isVoided: false },
        data: {
          isVoided: true,
          voidReason: dto.reason,
          voidedAt: new Date(),
        },
      });
      if (voided.count === 0) {
        throw new ConflictException({
          code: 'PAYMENT_ALREADY_VOIDED',
          message: 'To‘lov allaqachon bekor qilingan',
        });
      }

      // Holat qulf ostida qayta o'qilgan sotuv va qayta hisoblangan qoldiqdan aniqlanadi
      // (tranzaksiyadan oldingi eski `payment.sale.status` ga tayanilmaydi).
      const locked = await tx.sale.findUniqueOrThrow({
        where: { id: payment.saleId },
        include: { payments: true, schedules: { orderBy: { number: 'asc' } } },
      });
      if (String(locked.status).toUpperCase() === 'CLOSED') {
        const { remaining } = this.summaryService.calculateSaleSummary(
          locked,
          locked.payments,
        );
        if (remaining > 0) {
          await tx.sale.updateMany({
            where: { id: payment.saleId, status: 'CLOSED' },
            data: { status: 'ACTIVE' },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          dealershipId,
          action: 'payment.void',
          entity: 'payment',
          entityId: paymentId,
          payload: { reason: dto.reason },
        },
      });
    });

    // Notify owners
    sendPaymentVoidedPush(
      this.pushContext,
      dealershipId,
      payment.sale,
      payment.amount,
      dto.reason,
    ).catch(() => null);

    return { message: 'To‘lov muvaffaqiyatli bekor qilindi' };
  }

  async getPayments(dealershipId: string, query: GetPaymentsDto = {}) {
    const { page, limit, skip } = parsePagination(query);
    const where = buildPaymentsWhere(dealershipId, query);

    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        // P-11: `date` — kun (bir kunda ko'p to'lov): kiritilgan vaqt, so'ng `id` hal qiladi.
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        include: {
          sale: {
            select: {
              id: true,
              buyerName: true,
              buyerPhone: true,
              car: {
                select: { model: true, plate: true },
              },
            },
          },
        },
      }),
      this.prisma.payment.count({ where }),
    ]);

    const formattedPayments = payments.map(formatPaymentListItem);

    return buildPaginatedResult(formattedPayments, total, page, limit);
  }

  async getReceipt(dealershipId: string, id: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, dealershipId },
      include: {
        dealership: true,
        sale: {
          include: { car: true },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'Toʻlov topilmadi',
      });
    }

    return formatReceipt(payment);
  }
}
