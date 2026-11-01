import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { CreateSaleDto } from './dto/create-sale.dto.js';
import { CreateLegacySaleDto } from './dto/create-legacy-sale.dto.js';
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
  addMonthsClamped,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatPaymentItem,
  formatReceiptNumber,
  normalizePlate,
  generateSaleReportText,
  validatePassportNumber,
  validatePassportPinfl,
  splitEvenly,
} from '../../common/helpers/format.helper.js';
import { UpdatePassportDto } from './dto/update-passport.dto.js';
import {
  PassportStorageService,
  type PassportSide,
  type UploadedImage,
} from '../../common/services/passport-storage.service.js';

@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
    private readonly firebase: FirebaseService,
    private readonly storage: PassportStorageService,
  ) {}

  /** Sotuv paytidagi mashina egasi (sotuvchi) ma'lumotining nusxasi — shartnomada o'zgarmay qoladi. */
  private prevOwnerSnapshot(car: {
    sellerName: string | null;
    sellerPhone: string | null;
    sellerPassport: string | null;
    sellerPinfl: string | null;
  }) {
    return {
      prevOwnerName: car.sellerName ?? '',
      prevOwnerPhone: car.sellerPhone ?? '',
      prevOwnerPassport: car.sellerPassport ?? '',
      prevOwnerPinfl: car.sellerPinfl ?? '',
    };
  }

  private validateCustomSchedule(
    isPlan: boolean,
    price: number,
    downPayment: number,
    months: number,
    firstDueDateStr: string | null | undefined,
    schedule: Array<{ due_date: string; amount: number; paid?: boolean }>,
  ) {
    if (!isPlan) {
      throw new UnprocessableEntityException({
        code: 'SCHEDULE_ONLY_FOR_PLAN',
        message: 'Jadval faqat nasiya shartnomasi uchun kiritilishi mumkin',
      });
    }

    if (schedule.length !== months) {
      throw new UnprocessableEntityException({
        code: 'SCHEDULE_LENGTH_MISMATCH',
        message: `Jadvaldagi oylar soni (${schedule.length}) shartnoma muddatiga (${months}) teng bo‘lishi kerak`,
      });
    }

    this.assertScheduleRows(schedule);

    if (firstDueDateStr && schedule[0]?.due_date !== firstDueDateStr) {
      throw new UnprocessableEntityException({
        code: 'FIRST_DUE_DATE_MISMATCH',
        message:
          'Jadvaldagi birinchi sana birinchi to‘lov sanasiga teng bo‘lishi kerak',
      });
    }

    const expectedFinanced = price - downPayment;
    const actualSum = schedule.reduce(
      (sum, item) => sum + Number(item.amount),
      0,
    );

    if (actualSum !== expectedFinanced) {
      throw new UnprocessableEntityException({
        code: 'SCHEDULE_SUM_MISMATCH',
        message: 'Oylar yig‘indisi qoldiqqa teng bo‘lishi kerak',
      });
    }
  }

  /** Har bir oy summasi musbat, sanalar esa qat'iy o'sib boruvchi bo'lishi kerak. */
  private assertScheduleRows(
    schedule: Array<{ due_date: string; amount: number }>,
  ) {
    schedule.forEach((item, i) => {
      if (!item.amount || item.amount <= 0) {
        throw new UnprocessableEntityException({
          code: 'INVALID_SCHEDULE_AMOUNT',
          message: 'Oylik to‘lov summasi musbat bo‘lishi kerak',
        });
      }
      if (i > 0 && item.due_date <= schedule[i - 1].due_date) {
        throw new UnprocessableEntityException({
          code: 'SCHEDULE_DATES_NOT_ASCENDING',
          message: 'To‘lov sanalari ketma-ket o‘sib borishi kerak',
        });
      }
    });
  }

  /**
   * Daftardan ko'chirilgan jadval: summa yozilmagan oylarga qoldiqning taqsimlanmagan qismi teng bo'linadi.
   * Yig'indi qoldiqqa teng bo'lishi shart emas — shartnoma jami = boshlang'ich + oylar yig'indisi.
   * Summasi 0 bo'lib qolgan oylar (qoldiq allaqachon yopilgan) jadvalga kirmaydi.
   */
  private resolveLegacySchedule(
    saleDate: string,
    firstDueDate: string | undefined,
    months: number,
    financed: number,
    rows: Array<{ due_date: string; amount?: number; paid?: boolean }>,
  ) {
    const dates = rows.length
      ? rows.map((r) => r.due_date)
      : this.summaryService.buildScheduleDates(saleDate, firstDueDate, months);
    const amountOf = (i: number) => Number(rows[i]?.amount || 0);
    const filled = dates.reduce((sum, _, i) => sum + amountOf(i), 0);
    const emptyCount = dates.filter((_, i) => amountOf(i) <= 0).length;
    const shares = splitEvenly(Math.max(0, financed - filled), emptyCount);

    return dates
      .map((due_date, i) => ({
        due_date,
        amount: amountOf(i) > 0 ? amountOf(i) : (shares.shift() ?? 0),
        paid: Boolean(rows[i]?.paid),
      }))
      .filter((r) => r.amount > 0);
  }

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

    if (dto.schedule && dto.schedule.length > 0) {
      this.validateCustomSchedule(
        isPlan,
        price,
        downPayment,
        months,
        dto.first_due_date,
        dto.schedule,
      );

      const customFinanced = price - downPayment;
      const previewSchedule = dto.schedule.map((row, idx) => ({
        number: idx + 1,
        due_date: row.due_date,
        amount: Number(row.amount),
        covered: 0,
        left: Number(row.amount),
        state: 'upcoming',
      }));

      return {
        monthly_payment: Number(dto.schedule[0].amount),
        last_payment: Number(dto.schedule[dto.schedule.length - 1].amount),
        financed: customFinanced,
        total: downPayment + customFinanced,
        schedule: previewSchedule,
      };
    }

    const planCalc = isPlan
      ? dto.schedule && dto.schedule.length > 0
        ? {
            remainder: price - downPayment,
            financed: price - downPayment,
            monthlyPayment: Number(dto.schedule[0].amount),
            lastPayment: Number(dto.schedule[dto.schedule.length - 1].amount),
            total: price,
          }
        : this.summaryService.calculateInstallmentPlan(
            price,
            downPayment,
            months,
          )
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
    const todayStr = getTashkentToday();
    const isLegacy = Boolean(dto.is_legacy);

    if (isLegacy) {
      if (dto.sale_date < '2023-01-01' || dto.sale_date > todayStr) {
        throw new UnprocessableEntityException({
          code: 'INVALID_LEGACY_SALE_DATE',
          message:
            'Avvalgi sotuv sanasi 2023-01-01 dan bugungacha bo‘lishi kerak',
        });
      }
      if (dto.first_due_date) {
        if (dto.first_due_date <= dto.sale_date) {
          throw new UnprocessableEntityException({
            code: 'FIRST_DUE_DATE_BEFORE_SALE',
            message:
              'Birinchi to‘lov sanasi sotuv kunidan keyin bo‘lishi kerak',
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

    if (dto.schedule && dto.schedule.length > 0) {
      this.validateCustomSchedule(
        isPlan,
        price,
        downPayment,
        months,
        dto.first_due_date,
        dto.schedule,
      );
    }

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
    // Sana va summalar bir-biriga zid bo'lmasin: aks holda qarz, jadval va kechikish noto'g'ri chiqadi.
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
      if (dto.first_due_date && dto.first_due_date < dto.sale_date) {
        throw new UnprocessableEntityException({
          code: 'FIRST_DUE_DATE_BEFORE_SALE',
          message:
            'Birinchi toʻlov sanasi sotuv sanasidan oldin boʻlishi mumkin emas',
        });
      }
    }

    const planCalc = isPlan
      ? dto.schedule && dto.schedule.length > 0
        ? {
            remainder: price - downPayment,
            financed: price - downPayment,
            monthlyPayment: Number(dto.schedule[0].amount),
            lastPayment: Number(dto.schedule[dto.schedule.length - 1].amount),
            total: price,
          }
        : this.summaryService.calculateInstallmentPlan(
            price,
            downPayment,
            months,
          )
      : {
          remainder: 0,
          financed: 0,
          monthlyPayment: 0,
          lastPayment: 0,
          total: price,
        };

    const passportNumber = validatePassportNumber(dto.passport_number);
    const passportPinfl = validatePassportPinfl(dto.passport_pinfl);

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
      const owner = await tx.car.findUniqueOrThrow({
        where: { id: dto.car_id },
        select: {
          sellerName: true,
          sellerPhone: true,
          sellerPassport: true,
          sellerPinfl: true,
        },
      });
      const sale = await tx.sale.create({
        data: {
          dealershipId,
          carId: dto.car_id,
          ...this.prevOwnerSnapshot(owner),
          buyerName: dto.buyer_name,
          buyerPhone: dto.buyer_phone || '',
          passportNumber,
          passportPinfl,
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

    // Step 5: Send Push Notification asynchronously (skip for legacy)
    if (!isLegacy) {
      this.sendSaleCreatedPush(dealershipId, result.sale).catch(() => null);
    }

    return this.getSaleById(dealershipId, result.sale.id);
  }

  private async sendSaleCreatedPush(dealershipId: string, sale: any) {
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

    if (
      query.legacy !== undefined &&
      query.legacy !== null &&
      query.legacy !== ''
    ) {
      const isLegacyBool =
        query.legacy === true ||
        String(query.legacy).toLowerCase() === 'true' ||
        String(query.legacy) === '1';
      const isNotLegacyBool =
        query.legacy === false ||
        String(query.legacy).toLowerCase() === 'false' ||
        String(query.legacy) === '0';

      if (isLegacyBool) {
        where.isLegacy = true;
      } else if (isNotLegacyBool) {
        where.isLegacy = false;
      }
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
          schedules: {
            orderBy: { number: 'asc' },
          },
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
        schedules: {
          orderBy: { number: 'asc' },
        },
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
      passport_number: sale.passportNumber || '',
      passport_pinfl: sale.passportPinfl || '',
      passport_photo: sale.passportPhoto || '',
      passport_photo_back: sale.passportPhotoBack || '',
      prev_owner_name: sale.prevOwnerName || '',
      prev_owner_phone: sale.prevOwnerPhone || '',
      prev_owner_passport: sale.prevOwnerPassport || '',
      prev_owner_pinfl: sale.prevOwnerPinfl || '',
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
      is_legacy: Boolean(sale.isLegacy),
      schedule:
        sale.schedules && sale.schedules.length > 0
          ? sale.schedules.map((s: any) => ({
              number: s.number,
              due_date: formatDateString(s.dueDate),
              amount: Number(s.amount),
            }))
          : null,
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
          passportPhoto: '',
          passportPhotoBack: '',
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

    this.storage.remove(dealershipId, id);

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
        schedules: { orderBy: { number: 'asc' } },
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

  async updatePassport(
    dealershipId: string,
    id: string,
    dto: UpdatePassportDto,
  ) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId },
      include: {
        car: true,
        payments: { orderBy: { createdAt: 'desc' } },
        schedules: { orderBy: { number: 'asc' } },
      },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Ma‘lumot topilmadi',
      });
    }

    const data: any = {};

    if (dto.passport_number !== undefined) {
      data.passportNumber = validatePassportNumber(dto.passport_number);
    }

    if (dto.passport_pinfl !== undefined) {
      data.passportPinfl = validatePassportPinfl(dto.passport_pinfl);
    }

    const updated = await this.prisma.sale.update({
      where: { id },
      data,
      include: {
        car: true,
        payments: { orderBy: { createdAt: 'desc' } },
        schedules: { orderBy: { number: 'asc' } },
      },
    });

    const today = getTashkentToday();
    const summary = this.summaryService.calculateSaleSummary(
      updated,
      updated.payments,
      today,
    );

    return this.formatSale(
      updated,
      summary,
      updated.payments.map(formatPaymentItem),
    );
  }

  async uploadPassportPhoto(
    dealershipId: string,
    id: string,
    file: UploadedImage | undefined,
    side: PassportSide = 'front',
  ) {
    this.storage.assertValidImage(file);
    const sale = await this.findSaleOrThrow(dealershipId, id);

    if (String(sale.status).toUpperCase() === 'CANCELLED') {
      throw new ConflictException({
        code: 'SALE_ALREADY_CANCELLED',
        message: "Bekor qilingan sotuvga rasm yuklab bo'lmaydi",
      });
    }

    this.storage.save(dealershipId, id, side, file!);

    const url = `/sales/${id}/${side === 'back' ? 'passport-photo-back' : 'passport-photo'}`;
    await this.prisma.sale.update({
      where: { id },
      data:
        side === 'back' ? { passportPhotoBack: url } : { passportPhoto: url },
    });

    return side === 'back'
      ? { passport_photo_back: url }
      : { passport_photo: url };
  }

  async getPassportPhoto(
    dealershipId: string,
    id: string,
    side: PassportSide,
    res: Response,
  ) {
    const sale = await this.findSaleOrThrow(dealershipId, id);
    const url = side === 'back' ? sale.passportPhotoBack : sale.passportPhoto;

    if (!url) {
      throw new NotFoundException({
        code: 'PASSPORT_PHOTO_NOT_FOUND',
        message: 'Pasport rasmi topilmadi',
      });
    }

    this.storage.send(dealershipId, id, side, res);
  }

  private async findSaleOrThrow(dealershipId: string, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId },
    });

    if (!sale) {
      throw new NotFoundException({
        code: 'SALE_NOT_FOUND',
        message: 'Ma‘lumot topilmadi',
      });
    }

    return sale;
  }

  async migratePassportNotes(dealershipId?: string) {
    const where: any = {
      note: {
        contains: '[[PASPORT',
      },
    };

    if (dealershipId) {
      where.dealershipId = dealershipId;
    }

    const sales = await this.prisma.sale.findMany({ where });
    const passportRegex = /\[\[PASPORT\s*([A-Za-z0-9]+)\s*;\s*([0-9]+)\s*\]\]/;
    let updatedCount = 0;

    for (const sale of sales) {
      const match = sale.note?.match(passportRegex);
      if (!match) continue;

      const passportNumber = match[1].replace(/\s+/g, '').toUpperCase();
      const passportPinfl = match[2].trim();
      const cleanedNote = (sale.note || '')
        .replace(passportRegex, '')
        .replace(/^\s*\n|\n\s*$/g, '')
        .trim();

      await this.prisma.sale.update({
        where: { id: sale.id },
        data: {
          passportNumber,
          passportPinfl,
          note: cleanedNote,
        },
      });
      updatedCount++;
    }

    return {
      found: sales.length,
      migrated: updatedCount,
    };
  }

  /**
   * POST /sales/legacy - Bitta soʻrovda avvalgi mashina, sotuv va toʻlovlarni saqlash
   */
  async createLegacySale(dealershipId: string, dto: CreateLegacySaleDto) {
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
      ? this.resolveLegacySchedule(
          saleData.sale_date,
          saleData.first_due_date,
          requestedMonths,
          price - downPayment,
          rawSchedule,
        )
      : [];
    const months = schedule.length;

    if (isPlan) {
      this.assertScheduleRows(schedule);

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

    const result = await this.prisma.$transaction(async (tx) => {
      // 1. Create Car with status SOLD, createdAt = saleDate
      const plateNormalized = normalizePlate(carData.plate);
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
          ...this.prevOwnerSnapshot(car),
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

      const createdPayments: any[] = [];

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

    return this.getSaleById(dealershipId, result.sale.id);
  }

  /**
   * POST /sales/migrate-legacy - Eski izohlardagi [[AVVALGI]] va [[JADVAL ...]] larni ko'chirish
   */
  async migrateLegacyNotes(dealershipId?: string) {
    const where: any = {};
    if (dealershipId) where.dealershipId = dealershipId;

    const sales = await this.prisma.sale.findMany({
      where: {
        ...where,
        OR: [
          { note: { contains: '[[AVVALGI]]' } },
          { note: { contains: '[[JADVAL' } },
        ],
      },
      include: {
        schedules: true,
      },
    });

    let migratedCount = 0;
    const details: any[] = [];

    for (const sale of sales) {
      let note = sale.note || '';
      let isLegacy = sale.isLegacy;
      let scheduleCreated = false;

      if (note.includes('[[AVVALGI]]')) {
        isLegacy = true;
        note = note.replace(/\[\[AVVALGI\]\]/gi, '');
      }

      const jadvalMatch = note.match(/\[\[JADVAL\s+([^\]]+)\]\]/i);
      if (jadvalMatch) {
        const rowsStr = jadvalMatch[1].trim();
        const parts = rowsStr
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean);

        if (sale.schedules.length === 0 && parts.length > 0) {
          const scheduleData: any[] = [];
          for (let i = 0; i < parts.length; i++) {
            const [dStr, aStr] = parts[i].split(':');
            if (dStr && aStr) {
              scheduleData.push({
                saleId: sale.id,
                number: i + 1,
                dueDate: parseDateString(dStr.trim()),
                amount: BigInt(aStr.trim()),
              });
            }
          }

          if (scheduleData.length > 0) {
            await this.prisma.saleSchedule.createMany({
              data: scheduleData,
            });
            scheduleCreated = true;
            isLegacy = true;
          }
        }

        note = note.replace(/\[\[JADVAL\s+[^\]]+\]\]/gi, '');
      }

      const cleanNote = note.trim();
      await this.prisma.sale.update({
        where: { id: sale.id },
        data: {
          isLegacy,
          note: cleanNote,
        },
      });

      migratedCount++;
      details.push({
        sale_id: sale.id,
        is_legacy: isLegacy,
        schedule_created: scheduleCreated,
      });
    }

    return {
      found: sales.length,
      migrated: migratedCount,
      details,
    };
  }
}
