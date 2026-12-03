import type { Actor } from '../../common/helpers/staff-access.helper.js';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { CreateSaleDto } from './dto/create-sale.dto.js';
import { CreateLegacySaleDto } from './dto/create-legacy-sale.dto.js';
import { createLegacySale } from './sales-legacy.js';
import {
  migrateLegacyNotes,
  migratePassportNotes,
} from './sales-migrations.js';
import { createSale } from './sales-create.js';
import {
  getPassportPhoto,
  updatePassport,
  uploadPassportPhoto,
  type PassportContext,
} from './sales-passport.js';
import {
  assertScheduleRows,
  previewSale,
  resolveLegacySchedule,
  validateCustomSchedule,
  type ScheduleRowInput,
} from './sales-schedule.js';
import {
  buildSalesWhere,
  formatSale,
  prevOwnerSnapshot,
  saleCarSelect,
  summaryPaymentSelect,
} from './sales-format.js';
import { GetSalesDto } from './dto/get-sales.dto.js';
import {
  parsePagination,
  buildPaginatedResult,
} from '../../common/helpers/pagination.helper.js';
import {
  formatDateDisplay,
  getTashkentToday,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatPaymentItem,
  generateSaleReportText,
} from '../../common/helpers/format.helper.js';
import { UpdatePassportDto } from './dto/update-passport.dto.js';
import {
  PassportStorageService,
  type PassportSide,
  type UploadedImage,
} from '../../common/services/passport-storage.service.js';

/**
 * Sotuvlar: ro'yxat, ko'rish, bekor qilish va hisobot matni shu yerda;
 * yangi sotuv (`sales-create`), nasiya jadvali (`sales-schedule`), pasport (`sales-passport`),
 * avvalgi sotuv (`sales-legacy`) va eski izohlarni ko'chirish (`sales-migrations`) alohida fayllarda.
 */
@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
    private readonly firebase: FirebaseService,
    private readonly storage: PassportStorageService,
  ) {}

  private get passportContext(): PassportContext {
    return {
      prisma: this.prisma,
      summaryService: this.summaryService,
      storage: this.storage,
    };
  }

  /** Sotuv paytidagi mashina egasi (sotuvchi) ma'lumotining nusxasi — shartnomada o'zgarmay qoladi. */
  prevOwnerSnapshot(car: Parameters<typeof prevOwnerSnapshot>[0]) {
    return prevOwnerSnapshot(car);
  }

  validateCustomSchedule(
    isPlan: boolean,
    price: number,
    downPayment: number,
    months: number,
    firstDueDateStr: string | null | undefined,
    schedule: ScheduleRowInput[],
  ) {
    validateCustomSchedule(
      isPlan,
      price,
      downPayment,
      months,
      firstDueDateStr,
      schedule,
    );
  }

  /** Har bir oy summasi musbat, sanalar esa qat'iy o'sib boruvchi bo'lishi kerak. */
  assertScheduleRows(schedule: Array<{ due_date: string; amount: number }>) {
    assertScheduleRows(schedule);
  }

  /** Daftardan ko'chirilgan jadvalning bo'sh oylariga qoldiqni teng bo'lib berish. */
  resolveLegacySchedule(
    saleDate: string,
    firstDueDate: string | undefined,
    months: number,
    financed: number,
    rows: Array<{ due_date: string; amount?: number; paid?: boolean }>,
  ) {
    return resolveLegacySchedule(
      this.summaryService,
      saleDate,
      firstDueDate,
      months,
      financed,
      rows,
    );
  }

  /**
   * 5.2. POST /sales/preview
   */
  async previewSale(dto: CreateSaleDto) {
    return previewSale(this.summaryService, dto);
  }

  /**
   * 5.2. POST /sales (Transaction)
   */
  async createSale(dealershipId: string, dto: CreateSaleDto, actor?: Actor) {
    return createSale(
      {
        prisma: this.prisma,
        summaryService: this.summaryService,
        firebase: this.firebase,
        getSaleById: this.getSaleById.bind(this),
        actor,
      },
      dealershipId,
      dto,
    );
  }

  /**
   * 5.2. GET /sales
   */
  async getSales(dealershipId: string, query: GetSalesDto = {}) {
    const today = getTashkentToday();
    const { page, limit, skip } = parsePagination(query);
    const where = buildSalesWhere(dealershipId, query);

    const [sales, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        // P-11: bir xil vaqtda `id` hal qiladi — sahifalar orasida takror/yo'qolish yo'q.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        include: {
          // P-4: faqat javobga kerakli ustunlar (pasport va boshqa maydonlarsiz).
          car: { select: saleCarSelect },
          payments: {
            where: { isVoided: false },
            select: summaryPaymentSelect,
          },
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

      return formatSale(sale, summary);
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
        car: { select: saleCarSelect },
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

    return formatSale(sale, summary, sale.payments.map(formatPaymentItem));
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
      // 1. Cancel sale — shartli yozuv: bir vaqtda kelgan ikkinchi "bekor qilish" hech narsani o'zgartirmaydi.
      const cancelled = await tx.sale.updateMany({
        where: { id, dealershipId, status: { not: 'CANCELLED' } },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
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

    await this.storage.remove(dealershipId, id);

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
    return updatePassport(this.passportContext, dealershipId, id, dto);
  }

  async uploadPassportPhoto(
    dealershipId: string,
    id: string,
    file: UploadedImage | undefined,
    side: PassportSide = 'front',
  ) {
    return uploadPassportPhoto(
      this.passportContext,
      dealershipId,
      id,
      file,
      side,
    );
  }

  async getPassportPhoto(
    dealershipId: string,
    id: string,
    side: PassportSide,
    res: Response,
  ) {
    return getPassportPhoto(this.passportContext, dealershipId, id, side, res);
  }

  /**
   * POST /sales/legacy - Bitta soʻrovda avvalgi mashina, sotuv va toʻlovlarni saqlash
   */
  async createLegacySale(dealershipId: string, dto: CreateLegacySaleDto) {
    return createLegacySale(
      {
        prisma: this.prisma,
        summaryService: this.summaryService,
        prevOwnerSnapshot: this.prevOwnerSnapshot.bind(this),
        assertScheduleRows: this.assertScheduleRows.bind(this),
        resolveLegacySchedule: this.resolveLegacySchedule.bind(this),
        getSaleById: this.getSaleById.bind(this),
      },
      dealershipId,
      dto,
    );
  }

  /** POST /sales/migrate-passports: eski izohlardagi pasport belgilarini maydonlarga ko'chirish. */
  async migratePassportNotes(dealershipId?: string) {
    return migratePassportNotes(this.prisma, dealershipId);
  }

  /** POST /sales/migrate-legacy: eski izohlardagi [[AVVALGI]] va [[JADVAL ...]] larni ko'chirish. */
  async migrateLegacyNotes(dealershipId?: string) {
    return migrateLegacyNotes(this.prisma, dealershipId);
  }
}
