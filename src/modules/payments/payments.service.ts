import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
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
import {
  formatDateString,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatMoney,
  formatPaymentItem,
  formatReceiptNumber,
} from '../../common/helpers/format.helper.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
    private readonly firebase: FirebaseService,
  ) {}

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
  ) {
    if (!dto.amount || dto.amount <= 0) {
      throw new BadRequestException({
        code: 'INVALID_AMOUNT',
        message: 'To‘lov summasi 0 dan katta bo‘lishi kerak',
      });
    }

    const sale = await this.prisma.sale.findFirst({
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
      const existingPayment = await this.prisma.payment.findFirst({
        where: {
          dealershipId,
          saleId,
          idempotencyKey: trimmedKey,
          createdAt: { gte: since24HoursAgo },
        },
      });

      if (existingPayment) {
        const currentSummary = this.summaryService.calculateSaleSummary(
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

    const currentSummary = this.summaryService.calculateSaleSummary(
      sale,
      sale.payments,
    );

    if (dto.amount > currentSummary.remaining) {
      throw new UnprocessableEntityException({
        code: 'AMOUNT_EXCEEDS_REMAINING',
        message: 'Qoldiq qarzdan koʻp summa kiritildi',
      });
    }

    const todayStr = getTashkentToday();
    const dateStr = dto.date ? formatDateString(dto.date) : todayStr;
    const saleDateStr = formatDateString(sale.saleDate);

    if (dateStr > todayStr) {
      throw new UnprocessableEntityException({
        code: 'FUTURE_PAYMENT_DATE',
        message: 'To‘lov sanasi kelajakda bo‘lishi mumkin emas',
      });
    }

    if (dateStr < saleDateStr) {
      throw new UnprocessableEntityException({
        code: 'PAYMENT_BEFORE_SALE',
        message: 'To‘lov sanasi sotuv sanasidan oldin bo‘lishi mumkin emas',
      });
    }

    if (sale.isLegacy && dateStr < '2023-01-01') {
      throw new UnprocessableEntityException({
        code: 'INVALID_PAYMENT_DATE',
        message: 'To‘lov sanasi 2023-01-01 dan oldin bo‘lishi mumkin emas',
      });
    }

    const paymentDate = parseDateString(dto.date);
    const methodUpper = (dto.method?.toUpperCase() || 'CASH') as any;

    const result = await this.prisma.$transaction(async (tx) => {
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
      const lockedSummary = this.summaryService.calculateSaleSummary(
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
      const fresh = await this.prisma.sale.findUniqueOrThrow({
        where: { id: saleId },
        include: { payments: true, schedules: { orderBy: { number: 'asc' } } },
      });
      return {
        payment: formatPaymentItem(result.payment),
        summary: this.summaryService.calculateSaleSummary(
          fresh,
          fresh.payments,
        ),
      };
    }

    // 5. Send push notification asynchronously
    const excludeToken = callerDeviceToken || (dto as any).device_token;

    // 5. Recalculate summary with new payment
    const allPayments = result.payments ?? [...sale.payments, result.payment];

    const updatedSummary = this.summaryService.calculateSaleSummary(
      sale,
      allPayments,
    );

    // 6. Send push notification in background (skip for legacy / past-dated payments)
    const isPastDatedLegacy = Boolean(sale.isLegacy);
    if (!isPastDatedLegacy) {
      this.sendPaymentReceivedPush(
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

  private async sendPaymentReceivedPush(
    dealershipId: string,
    sale: any,
    amount: number,
    method?: string,
    payment?: any,
    excludeDeviceToken?: string,
    updatedSummary?: any,
  ) {
    const devices = await this.prisma.deviceToken.findMany({
      where: {
        dealershipId,
        ...(excludeDeviceToken ? { token: { not: excludeDeviceToken } } : {}),
      },
    });

    const tokens = devices.map((d) => d.token);
    if (tokens.length === 0) return;

    const todayStr = getTashkentToday();
    const todayDate = parseDateString(todayStr);

    const todayPayments = await this.prisma.payment.findMany({
      where: {
        saleId: sale.id,
        date: todayDate,
        isVoided: false,
      },
    });

    const paymentCount = todayPayments.length;
    const totalTodayAmount = todayPayments.reduce(
      (sum, p) => sum + Number(p.contractAmount ?? p.amount),
      0,
    );

    const isPlan = String(sale.type).toLowerCase() === 'plan';
    const partialItem =
      isPlan && updatedSummary?.schedule
        ? updatedSummary.schedule.find(
            (item: any) => item.covered > 0 && item.left > 0,
          )
        : null;

    const methodLabel =
      method === 'card' ? 'Karta' : method === 'transfer' ? 'Oʻtkazma' : 'Naqd';

    let title = 'Toʻlov qabul qilindi';
    let body = `${sale.buyerName} — ${formatMoney(amount)} (${methodLabel})`;

    if (partialItem) {
      title = 'Qisman toʻlov qabul qilindi';
      body = `${sale.buyerName} — ${formatMoney(amount)} (${methodLabel}). ${partialItem.number}-oy uchun qoldiq: ${formatMoney(partialItem.left)}`;
    } else if (updatedSummary?.is_closed) {
      title = 'Shartnoma toʻliq yopildi';
      body = `${sale.buyerName} — ${formatMoney(amount)} (${methodLabel}). Shartnoma toʻliq toʻlandi!`;
    } else if (paymentCount >= 2) {
      title = `${sale.buyerName}: ${paymentCount} ta toʻlov`;
      body = `Bugun jami ${formatMoney(totalTodayAmount)} toʻlandi`;
    }

    const notificationId = crypto.randomUUID();
    const notificationType = partialItem ? 'partial_payment' : 'payment';

    const pushData: Record<string, string> = {
      type: notificationType,
      sale_id: String(sale.id),
      notification_id: notificationId,
      screen: 'contract',
      is_partial: partialItem ? 'true' : 'false',
    };

    if (partialItem) {
      pushData.partial_month = String(partialItem.number);
      pushData.partial_left = String(partialItem.left);
    }

    if (payment) {
      pushData.payment_id = String(payment.id);
      pushData.amount = String(
        payment.contractAmount ?? payment.amount ?? amount,
      );

      pushData.receipt_number = String(payment.receiptNumber || '');
      pushData.date = payment.date ? formatDateString(payment.date) : todayStr;
    }

    const androidTag = `payment-${sale.id}-${todayStr}`;
    const collapseKey = `payment-${sale.id}`;

    const invalidTokens = await this.firebase.sendMulticast(
      tokens,
      title,
      body,
      pushData,
      {
        androidTag,
        collapseKey,
      },
    );

    if (invalidTokens.length > 0) {
      await this.prisma.deviceToken.deleteMany({
        where: { token: { in: invalidTokens } },
      });
    }

    await this.prisma.notification.create({
      data: {
        id: notificationId,
        dealershipId,
        type: notificationType,
        title,
        body,
        data: pushData,
      },
    });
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

    if (String(payment.kind).toUpperCase() !== 'INSTALLMENT') {
      throw new BadRequestException({
        code: 'CANNOT_VOID_INITIAL_PAYMENT',
        message: 'Faqat oylik to‘lovlarni bekor qilish mumkin',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: paymentId },
        data: {
          isVoided: true,
          voidReason: dto.reason,
          voidedAt: new Date(),
        },
      });

      // If sale was closed, revert to active
      if (String(payment.sale.status).toUpperCase() === 'CLOSED') {
        await tx.sale.update({
          where: { id: payment.saleId },
          data: { status: 'ACTIVE' },
        });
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
    this.sendPaymentVoidedPush(
      dealershipId,
      payment.sale,
      payment.amount,
      dto.reason,
    ).catch(() => null);

    return { message: 'To‘lov muvaffaqiyatli bekor qilindi' };
  }

  private async sendPaymentVoidedPush(
    dealershipId: string,
    sale: any,
    amount: bigint,
    reason: string,
  ) {
    const owners = await this.prisma.deviceToken.findMany({
      where: {
        dealershipId,
      },
    });

    const tokens = owners.map((d) => d.token);
    if (tokens.length === 0) return;

    const todayStr = getTashkentToday();
    const title = 'To‘lov bekor qilindi';
    const body = `${sale.buyerName} — ${formatMoney(amount)}. Sabab: ${reason}`;

    const pushData = {
      type: 'payment_voided',
      screen: 'contract',
      sale_id: String(sale.id),
    };

    const androidTag = `payment-${sale.id}-${todayStr}`;
    const collapseKey = `payment-${sale.id}`;

    await this.firebase.sendMulticast(tokens, title, body, pushData, {
      androidTag,
      collapseKey,
    });

    await this.prisma.notification.create({
      data: {
        dealershipId,
        type: 'payment_voided',
        title,
        body,
        data: pushData,
      },
    });
  }

  async getPayments(dealershipId: string, query: GetPaymentsDto = {}) {
    const { page, limit, skip } = parsePagination(query);

    const where: any = {
      dealershipId,
      isVoided: false,
    };

    if (query.from || query.to) {
      where.date = {};
      if (query.from) where.date.gte = parseDateString(query.from);
      if (query.to) where.date.lte = parseDateString(query.to);
    }

    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: { date: 'desc' },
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

    const formattedPayments = payments.map((p) => ({
      id: p.id,
      sale_id: p.saleId,
      buyer_name: p.sale.buyerName,
      buyer_phone: p.sale.buyerPhone,
      car: p.sale.car,
      date: formatDateString(p.date),
      amount: Number(p.amount),
      kind: String(p.kind).toLowerCase(),
      method: String(p.method).toLowerCase(),
      receipt_number: p.receiptNumber,
      note: p.note,
      created_at: p.createdAt,
    }));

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

    return {
      receipt_number: payment.receiptNumber,
      date: formatDateString(payment.date),
      amount: Number(payment.amount),
      kind: String(payment.kind).toLowerCase(),
      method: String(payment.method).toLowerCase(),
      is_voided: payment.isVoided,
      dealership_name: payment.dealership.name,
      buyer_name: payment.sale.buyerName,
      car: {
        model: payment.sale.car.model,
        year: payment.sale.car.year,
        plate: payment.sale.car.plate,
      },
      received_by: payment.dealership.name,
      created_at: payment.createdAt,
    };
  }
}
