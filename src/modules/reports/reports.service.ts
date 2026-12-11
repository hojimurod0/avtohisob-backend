import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { loadSalesWithPaymentTotals } from '../../common/services/sale-summary.loader.js';
import {
  getMonthBounds,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatOverdueItem,
  getUzbekMonthName,
} from '../../common/helpers/format.helper.js';
import { loadProfitReport, type ProfitRange } from './profit-report.js';

/** Oy hisobotidagi bitta qator: shu oyga tushgan to'lov. */
type MonthReportRow = {
  sale_id: string;
  buyer_name: string;
  car: { model: string; plate: string };
  due_date: string;
  amount: number;
  left: number;
  overdue: boolean;
};

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
  ) {}

  /**
   * 5.5. GET /reports/cash?date=YYYY-MM-DD
   */
  async getCashReport(dealershipId: string, queryDate?: string) {
    const today = queryDate || getTashkentToday();
    const currentMonthPrefix = today.slice(0, 7); // "YYYY-MM"

    const todayDateObj = parseDateString(today);
    const [firstDayOfMonth, lastDayOfMonth] =
      getMonthBounds(currentMonthPrefix);

    // Mustaqil so'rovlar parallel (P-2); to'lovlar SQL'da jamlanadi (P-1).
    const [
      activeSales,
      todayAgg,
      carsInStock,
      carsSoldThisMonth,
      carsSoldTotal,
      todayRefunds,
    ] = await Promise.all([
      loadSalesWithPaymentTotals(this.prisma, dealershipId, ['ACTIVE']),
      this.prisma.payment.aggregate({
        where: { dealershipId, date: todayDateObj, isVoided: false },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.prisma.car.count({
        where: { dealershipId, status: 'STOCK', deletedAt: null },
      }),
      this.prisma.sale.count({
        where: {
          dealershipId,
          isLegacy: false,
          saleDate: { gte: firstDayOfMonth, lte: lastDayOfMonth },
          status: { in: ['ACTIVE', 'CLOSED'] },
        },
      }),
      this.prisma.sale.count({
        where: { dealershipId, status: { in: ['ACTIVE', 'CLOSED'] } },
      }),
      // M-1: bugun bekor qilingan sotuvlarda mijozga qaytarilgan pul (kassadan chiqim).
      this.prisma.sale.aggregate({
        where: {
          dealershipId,
          status: 'CANCELLED',
          refundDate: todayDateObj,
          refundAmount: { gt: 0 },
        },
        _sum: { refundAmount: true },
        _count: { _all: true },
      }),
    ]);

    let streetMoney = 0;
    let thisMonthDue = 0;
    let thisMonthLeft = 0;
    let overdueTotal = 0;
    let overdueCount = 0;

    const upcomingMonthsMap = new Map<
      string,
      { month: string; title: string; amount: number; count: number }
    >();

    for (const { sale, totals } of activeSales) {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        totals.payments,
        today,
      );

      streetMoney += summary.remaining;

      if (summary.is_overdue && summary.overdue_amount > 0) {
        overdueTotal += summary.overdue_amount;
        overdueCount++;
      }

      for (const item of summary.schedule) {
        const itemMonth = item.due_date.slice(0, 7);

        // Check if item is in current month
        if (itemMonth === currentMonthPrefix) {
          thisMonthDue += item.amount;
          // TZ: "Shu oyning kechikkan elementi faqat Kechikkan qatorda hisoblanadi, ikki marta emas"
          if (item.state !== 'overdue') {
            thisMonthLeft += item.left;
          }
        } else if (itemMonth > currentMonthPrefix && item.left > 0) {
          // Future months
          const monthTitle =
            getUzbekMonthName(itemMonth.slice(5, 7)) || itemMonth;

          if (!upcomingMonthsMap.has(itemMonth)) {
            upcomingMonthsMap.set(itemMonth, {
              month: itemMonth,
              title: monthTitle,
              amount: 0,
              count: 0,
            });
          }

          const entry = upcomingMonthsMap.get(itemMonth)!;
          entry.amount += item.left;
          entry.count += 1;
        }
      }
    }

    const todayCollected = Number(todayAgg._sum.amount ?? 0);

    // Sort upcoming months chronologically
    const upcomingMonths = Array.from(upcomingMonthsMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month),
    );

    return {
      date: today,
      street_money: streetMoney,
      today: {
        // Bugun qabul qilingan to'lovlar (ro'yxat bilan bir xil); qaytarilgani alohida.
        collected: todayCollected,
        count: todayAgg._count._all,
        refunded: Number(todayRefunds._sum.refundAmount ?? 0),
        refunds_count: todayRefunds._count._all,
      },
      this_month: {
        due: thisMonthDue,
        left: thisMonthLeft,
      },
      overdue: {
        total: overdueTotal,
        count: overdueCount,
      },
      months: upcomingMonths,
      cars: {
        in_stock: carsInStock,
        sold_this_month: carsSoldThisMonth,
        sold_total: carsSoldTotal,
      },
    };
  }

  /**
   * 5.5. GET /reports/today-payments?date=...
   */
  async getTodayPayments(dealershipId: string, queryDate?: string) {
    const targetDate = queryDate || getTashkentToday();
    const dateObj = parseDateString(targetDate);

    const payments = await this.prisma.payment.findMany({
      where: {
        dealershipId,
        date: dateObj,
        isVoided: false,
      },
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
      orderBy: { createdAt: 'desc' },
    });

    return payments.map((p) => ({
      payment_id: p.id,
      sale_id: p.saleId,
      buyer_name: p.sale.buyerName,
      buyer_phone: p.sale.buyerPhone,
      car: p.sale.car,
      amount: Number(p.amount),
      kind: String(p.kind).toLowerCase(),
      method: String(p.method).toLowerCase(),
      receipt_number: p.receiptNumber,
      created_at: p.createdAt,
    }));
  }

  /**
   * 5.5. GET /reports/month?month=2026-11&mode=plan|left
   */
  async getMonthReport(
    dealershipId: string,
    month?: string,
    mode: 'plan' | 'left' = 'plan',
  ) {
    const today = getTashkentToday();
    const targetMonth = month || today.slice(0, 7);

    const activeSales = await loadSalesWithPaymentTotals(
      this.prisma,
      dealershipId,
      ['ACTIVE'],
    );

    const rows: MonthReportRow[] = [];

    for (const { sale, totals } of activeSales) {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        totals.payments,
        today,
      );

      for (const item of summary.schedule) {
        if (item.due_date.slice(0, 7) === targetMonth) {
          if (mode === 'left' && item.left <= 0) {
            continue;
          }

          rows.push({
            sale_id: sale.id,
            buyer_name: sale.buyerName,
            car: {
              model: sale.car.model,
              plate: sale.car.plate,
            },
            due_date: item.due_date,
            amount: item.amount,
            left: item.left,
            overdue: item.state === 'overdue',
          });
        }
      }
    }

    // Sort by due_date ascending
    return rows.sort((a, b) => a.due_date.localeCompare(b.due_date));
  }

  /**
   * 5.5. GET /reports/overdue
   */
  async getOverdueReport(dealershipId: string) {
    const today = getTashkentToday();

    const activeSales = await loadSalesWithPaymentTotals(
      this.prisma,
      dealershipId,
      ['ACTIVE'],
    );

    const rows: ReturnType<typeof formatOverdueItem>[] = [];

    for (const { sale, totals } of activeSales) {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        totals.payments,
        today,
      );

      if (summary.is_overdue && summary.overdue_amount > 0) {
        rows.push(
          formatOverdueItem(sale, summary.overdue_amount, summary.overdue_days),
        );
      }
    }

    return rows.sort((a, b) => b.overdue_days - a.overdue_days);
  }

  /**
   * BL-01. GET /reports/profit?from=&to= — davr foydasi, sof foyda va kassa (PostgreSQL agregatsiyasi,
   * qoidalar `profit-report.ts` da).
   */
  async getProfitReport(dealershipId: string, range: ProfitRange) {
    return loadProfitReport(this.prisma, dealershipId, range);
  }
}
