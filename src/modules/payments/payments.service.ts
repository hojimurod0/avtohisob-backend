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
import {
  formatDateString,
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

  async getSalePayments(dealershipId: number, saleId: number) {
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

  async previewPayment(dealershipId: number, saleId: number, amount: number) {
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, dealershipId },
      include: { payments: true },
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
    dealershipId: number,
    userId: number,
    saleId: number,
    dto: CreatePaymentDto,
  ) {
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, dealershipId },
      include: { payments: true, car: true },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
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

    const paymentDate = parseDateString(dto.date);
    const methodUpper = (dto.method?.toUpperCase() || 'CASH') as any;

    const result = await this.prisma.$transaction(async (tx) => {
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
          createdBy: userId,
        },
      });

      // 3. Check if sale is fully paid
      const newPaid = currentSummary.paid + dto.amount;
      const newRemaining = Math.max(0, currentSummary.total - newPaid);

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
          userId,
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

      return { payment, newRemaining };
    });

    // 5. Send push notification asynchronously
    this.sendPaymentReceivedPush(
      dealershipId,
      userId,
      sale,
      dto.amount,
      dto.method,
    ).catch(() => null);

    // 6. Recalculate summary with new payment
    const allPayments = [...sale.payments, result.payment];
    const updatedSummary = this.summaryService.calculateSaleSummary(
      sale,
      allPayments,
    );

    return {
      payment: formatPaymentItem(result.payment),
      summary: updatedSummary,
    };
  }

  private async sendPaymentReceivedPush(
    dealershipId: number,
    creatorUserId: number,
    sale: any,
    amount: number,
    method?: string,
  ) {
    const devices = await this.prisma.deviceToken.findMany({
      where: {
        user: { dealershipId, isActive: true, id: { not: creatorUserId } },
      },
    });

    const tokens = devices.map((d) => d.token);
    if (tokens.length === 0) return;

    const methodLabel =
      method === 'card' ? 'Karta' : method === 'transfer' ? 'Oʻtkazma' : 'Naqd';
    const title = 'Toʻlov qabul qilindi';
    const body = `${sale.buyerName} — ${formatMoney(amount)} (${methodLabel})`;

    const invalidTokens = await this.firebase.sendMulticast(
      tokens,
      title,
      body,
      {
        type: 'payment_received',
        screen: 'contract',
        sale_id: String(sale.id),
      },
    );

    if (invalidTokens.length > 0) {
      await this.prisma.deviceToken.deleteMany({
        where: { token: { in: invalidTokens } },
      });
    }

    await this.prisma.notification.create({
      data: {
        dealershipId,
        type: 'payment_received',
        title,
        body,
        data: { sale_id: sale.id, screen: 'contract' },
      },
    });
  }

  async voidPayment(
    dealershipId: number,
    userId: number,
    paymentId: number,
    dto: VoidPaymentDto,
  ) {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, dealershipId },
      include: { sale: true },
    });

    if (!payment) {
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'Toʻlov topilmadi',
      });
    }

    if (payment.isVoided) {
      throw new ConflictException({
        code: 'PAYMENT_ALREADY_VOIDED',
        message: 'Toʻlov allaqachon bekor qilingan',
      });
    }

    if (String(payment.kind).toUpperCase() !== 'INSTALLMENT') {
      throw new BadRequestException({
        code: 'CANNOT_VOID_INITIAL_PAYMENT',
        message: 'Faqat oylik toʻlovlarni bekor qilish mumkin',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: paymentId },
        data: {
          isVoided: true,
          voidReason: dto.reason,
          voidedAt: new Date(),
          voidedBy: userId,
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
          userId,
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

    return { message: 'Toʻlov muvaffaqiyatli bekor qilindi' };
  }

  private async sendPaymentVoidedPush(
    dealershipId: number,
    sale: any,
    amount: bigint,
    reason: string,
  ) {
    const owners = await this.prisma.deviceToken.findMany({
      where: {
        user: { dealershipId, role: 'OWNER', isActive: true },
      },
    });

    const tokens = owners.map((d) => d.token);
    if (tokens.length === 0) return;

    const title = 'Toʻlov bekor qilindi';
    const body = `${sale.buyerName} — ${formatMoney(amount)}. Sabab: ${reason}`;

    await this.firebase.sendMulticast(tokens, title, body, {
      type: 'payment_voided',
      screen: 'contract',
      sale_id: String(sale.id),
    });

    await this.prisma.notification.create({
      data: {
        dealershipId,
        type: 'payment_voided',
        title,
        body,
        data: { sale_id: sale.id, screen: 'contract' },
      },
    });
  }

  async getPayments(dealershipId: number, from?: string, to?: string) {
    const where: any = {
      dealershipId,
      isVoided: false,
    };

    if (from || to) {
      where.date = {};
      if (from) where.date.gte = parseDateString(from);
      if (to) where.date.lte = parseDateString(to);
    }

    const payments = await this.prisma.payment.findMany({
      where,
      orderBy: { date: 'desc' },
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
    });

    return payments.map((p) => ({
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
  }

  async getReceipt(dealershipId: number, id: number) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, dealershipId },
      include: {
        dealership: true,
        creator: true,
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
      received_by: payment.creator.name,
      created_at: payment.createdAt,
    };
  }
}
