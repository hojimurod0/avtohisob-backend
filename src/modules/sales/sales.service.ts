import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { CreateSaleDto } from './dto/create-sale.dto.js';
import { PromiseDateDto } from './dto/promise-date.dto.js';
import { GetSalesDto } from './dto/get-sales.dto.js';
import {
  parsePagination,
  buildPaginatedResult,
} from '../../common/helpers/pagination.helper.js';
import {
  formatDateDisplay,
  formatDateString,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatPaymentItem,
  formatReceiptNumber,
  generateSaleReportText,
} from '../../common/helpers/format.helper.js';

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
    private readonly firebase: FirebaseService,
  ) {}

  /**
   * 5.2. POST /sales/preview
   */
  async previewSale(dto: CreateSaleDto) {
    const isPlan = dto.type === 'plan';
    const price = Number(dto.price);
    const downPayment = Number(dto.down_payment || 0);
    const months = Number(dto.months || 0);

    if (isPlan) {
      if (downPayment >= price) {
        throw new BadRequestException({
          code: 'INVALID_DOWN_PAYMENT',
          message: 'Boshlangʻich toʻlov narxdan kam boʻlishi kerak',
        });
      }

      if (months < 1 || months > 120) {
        throw new BadRequestException({
          code: 'INVALID_MONTHS',
          message: 'Nasiya muddati 1 dan 120 oygacha boʻlishi kerak',
        });
      }
    }

    const planCalc = isPlan
      ? this.summaryService.calculateInstallmentPlan(price, downPayment, months)
      : {
          remainder: 0,
          financed: 0,
          monthlyPayment: 0,
          lastPayment: 0,
          total: price,
        };

    const dates = isPlan
      ? this.summaryService.buildScheduleDates(
          dto.sale_date,
          dto.first_due_date,
          months,
        )
      : [];

    const schedule = dates.map((due_date, idx) => {
      const num = idx + 1;
      const amount =
        num === months ? planCalc.lastPayment : planCalc.monthlyPayment;

      return {
        number: num,
        due_date,
        amount,
        covered: 0,
        left: amount,
        state: 'upcoming',
      };
    });

    return {
      monthly_payment: planCalc.monthlyPayment,
      last_payment: planCalc.lastPayment,
      financed: planCalc.financed,
      total: planCalc.total,
      schedule,
    };
  }

  /**
   * 5.2. POST /sales (Transaction)
   */
  async createSale(dealershipId: string, dto: CreateSaleDto) {
    const isPlan = dto.type === 'plan';
    const price = Number(dto.price);
    const downPayment = Number(dto.down_payment || 0);
    const months = Number(dto.months || 0);

    if (isPlan) {
      if (downPayment >= price) {
        throw new BadRequestException({
          code: 'INVALID_DOWN_PAYMENT',
          message: 'Boshlangʻich toʻlov narxdan kam boʻlishi kerak',
        });
      }

      if (months < 1 || months > 120) {
        throw new BadRequestException({
          code: 'INVALID_MONTHS',
          message: 'Nasiya muddati 1 dan 120 oygacha boʻlishi kerak',
        });
      }
    }

    const planCalc = isPlan
      ? this.summaryService.calculateInstallmentPlan(price, downPayment, months)
      : {
          remainder: 0,
          financed: 0,
          monthlyPayment: 0,
          lastPayment: 0,
          total: price,
        };

    const saleDate = parseDateString(dto.sale_date);
    const firstDueDate = dto.first_due_date
      ? parseDateString(dto.first_due_date)
      : null;

    // Transaction execution
    const result = await this.prisma.$transaction(async (tx) => {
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
        throw new ConflictException({
          code: 'CAR_ALREADY_SOLD',
          message: 'Bu mashina allaqachon sotilgan',
        });
      }

      // Step 2: Create Sale
      const sale = await tx.sale.create({
        data: {
          dealershipId,
          carId: dto.car_id,
          buyerName: dto.buyer_name,
          buyerPhone: dto.buyer_phone || '',
          passportPhoto: (dto as any).passport_photo || '',
          type: (isPlan ? 'PLAN' : 'CASH') as any,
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
          currency: 'UZS',
          note: dto.note || '',
          status: 'ACTIVE',
        },
        include: { car: true },
      });

      // Step 3: Create initial payment if needed
      let initialPayment: any = null;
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
          const kind = !isPlan ? 'CASH' : 'DOWN';

          initialPayment = await tx.payment.create({
            data: {
              dealershipId,
              saleId: sale.id,
              date: saleDate,
              amount: BigInt(paymentAmount),
              kind: kind as any,
              method: 'CASH',
              receiptNumber,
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

    // Step 5: Send Push Notification asynchronously
    this.sendSaleCreatedPush(dealershipId, result.sale).catch(
      () => null,
    );

    return this.getSaleById(dealershipId, result.sale.id);
  }

  private async sendSaleCreatedPush(
    dealershipId: string,
    sale: any,
  ) {
    const devices = await this.prisma.deviceToken.findMany({
      where: {
        dealershipId,
      },
    });

    const tokens = devices.map((d) => d.token);
    if (tokens.length === 0) return;

    const carModel = sale.car?.model || 'Mashina';
    const typeLabel =
      String(sale.type).toLowerCase() === 'plan'
        ? `Nasiya ${sale.months} oy`
        : 'Naqd';

    const title = 'Yangi sotuv';
    const body = `${carModel} — ${sale.buyerName}, ${typeLabel}`;

    const invalidTokens = await this.firebase.sendMulticast(
      tokens,
      title,
      body,
      {
        type: 'sale_created',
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
        type: 'sale_created',
        title,
        body,
        data: { sale_id: sale.id, screen: 'contract' },
      },
    });
  }

  /**
   * 5.2. GET /sales
   */
  async getSales(dealershipId: string, query: GetSalesDto = {}) {
    const today = getTashkentToday();
    const { page, limit, skip } = parsePagination(query);

    const where: any = {
      dealershipId,
    };

    if (query.status && query.status.toLowerCase() !== 'all') {
      where.status = query.status.toUpperCase() as any;
    }

    if (query.q && query.q.trim()) {
      const search = query.q.trim();
      where.OR = [
        { buyerName: { contains: search, mode: 'insensitive' } },
        { buyerPhone: { contains: search } },
        { car: { plate: { contains: search, mode: 'insensitive' } } },
        { car: { model: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [sales, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          car: true,
          payments: true,
        },
      }),
      this.prisma.sale.count({ where }),
    ]);

    const formattedSales = sales.map((sale) => {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        sale.payments,
        today,
      );

      return this.formatSale(sale, summary);
    });

    return buildPaginatedResult(formattedSales, total, page, limit);
  }

  /**
   * 5.2. GET /sales/:id
   */
  async getSaleById(dealershipId: string, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId },
      include: {
        car: true,
        payments: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const today = getTashkentToday();
    const summary = this.summaryService.calculateSaleSummary(
      sale,
      sale.payments,
      today,
    );

    return this.formatSale(sale, summary, sale.payments.map(formatPaymentItem));
  }

  private formatSale(sale: any, summary: any, payments?: any[]) {
    return {
      id: sale.id,
      car_id: sale.carId,
      car: {
        id: sale.car.id,
        model: sale.car.model,
        year: sale.car.year,
        plate: sale.car.plate,
      },
      buyer_name: sale.buyerName,
      buyer_phone: sale.buyerPhone,
      type: String(sale.type).toLowerCase(),
      sale_date: formatDateString(sale.saleDate),
      price: Number(sale.price),
      down_payment: Number(sale.downPayment),
      actual_down_payment:
        sale.actualDownPayment !== null ? Number(sale.actualDownPayment) : null,
      months: sale.months,
      first_due_date: sale.firstDueDate
        ? formatDateString(sale.firstDueDate)
        : null,
      rate_percent: Number(sale.ratePercent ?? 0),
      monthly_payment: Number(sale.monthlyPayment),
      last_payment: Number(sale.lastPayment),
      financed: Number(sale.financed),
      currency: sale.currency,
      note: sale.note,
      promise_date: sale.promiseDate
        ? formatDateString(sale.promiseDate)
        : null,
      promise_note: sale.promiseNote,
      status: String(sale.status).toLowerCase(),
      created_at: sale.createdAt,
      summary,
      ...(payments !== undefined ? { payments } : {}),
    };
  }

  /**
   * 5.2. PUT /sales/:id/promise
   */
  async updatePromise(dealershipId: string, id: string, dto: PromiseDateDto) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const promiseDate = dto.promise_date
      ? parseDateString(dto.promise_date)
      : null;

    const updated = await this.prisma.sale.update({
      where: { id },
      data: {
        promiseDate,
        promiseNote: dto.promise_note ?? '',
      },
    });

    return {
      id: updated.id,
      promise_date: updated.promiseDate
        ? formatDateString(updated.promiseDate)
        : null,
      promise_note: updated.promiseNote,
    };
  }

  /**
   * 5.2. POST /sales/:id/cancel (Owner only)
   */
  async cancelSale(dealershipId: string, id: string, reason: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    if (String(sale.status).toUpperCase() === 'CANCELLED') {
      throw new ConflictException({
        code: 'SALE_ALREADY_CANCELLED',
        message: 'Sotuv allaqachon bekor qilingan',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // 1. Cancel sale
      await tx.sale.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
        },
      });

      // 2. Void all payments
      await tx.payment.updateMany({
        where: { saleId: id, isVoided: false },
        data: {
          isVoided: true,
          voidReason: `Sotuv bekor qilindi (${reason})`,
          voidedAt: new Date(),
        },
      });

      // 3. Return car to stock
      await tx.car.update({
        where: { id: sale.carId },
        data: { status: 'STOCK' },
      });

      // 4. Audit log
      await tx.auditLog.create({
        data: {
          dealershipId,
          action: 'sale.cancel',
          entity: 'sale',
          entityId: id,
          payload: { reason },
        },
      });
    });

    return { message: 'Sotuv muvaffaqiyatli bekor qilindi' };
  }

  /**
   * 5.2 & 8. GET /sales/:id/report-text
   */
  async getReportText(dealershipId: string, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId },
      include: {
        car: true,
        dealership: true,
        payments: true,
      },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const summary = this.summaryService.calculateSaleSummary(
      sale,
      sale.payments,
    );

    const isPlan = String(sale.type).toLowerCase() === 'plan';
    const saleDateStr = formatDateDisplay(sale.saleDate);

    const text = generateSaleReportText({
      dealershipName: sale.dealership.name,
      saleDate: saleDateStr,
      buyerName: sale.buyerName,
      buyerPhone: sale.buyerPhone,
      carModel: sale.car.model,
      carYear: sale.car.year,
      carPlate: sale.car.plate,
      isPlan,
      months: sale.months,
      price: sale.price,
      downPayment: sale.downPayment,
      monthlyPayment: sale.monthlyPayment,
      remaining: summary.remaining,
    });

    return { text };
  }
}
