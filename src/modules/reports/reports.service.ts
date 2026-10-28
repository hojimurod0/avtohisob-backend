import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import {
  getMonthBounds,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatOverdueItem,
  getUzbekMonthName,
} from '../../common/helpers/format.helper.js';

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

    // 1. Fetch active sales with all payments and car
    const activeSales = await this.prisma.sale.findMany({
      where: {
        dealershipId,
        status: 'ACTIVE',
      },
      include: {
        car: true,
        schedules: { orderBy: { number: 'asc' } },
        payments: {
          where: { isVoided: false },
        },
      },
    });

    let streetMoney = 0;
    let thisMonthDue = 0;
    let thisMonthLeft = 0;
    let overdueTotal = 0;
    let overdueCount = 0;

    const upcomingMonthsMap = new Map<
      string,
      { month: string; title: string; amount: number; count: number }
    >();

    for (const sale of activeSales) {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        sale.payments,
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

    // 2. Today's collected payments
    const todayDateObj = parseDateString(today);
    const todayPayments = await this.prisma.payment.findMany({
      where: {
        dealershipId,
        date: todayDateObj,
        isVoided: false,
      },
    });

    let todayCollected = 0;
    for (const p of todayPayments) {
      todayCollected += Number(p.amount);
    }

    // 3. Cars count
    const carsInStock = await this.prisma.car.count({
      where: {
        dealershipId,
        status: 'STOCK',
        deletedAt: null,
      },
    });

    const [firstDayOfMonth, lastDayOfMonth] =
      getMonthBounds(currentMonthPrefix);

    const carsSoldThisMonth = await this.prisma.sale.count({
      where: {
        dealershipId,
        isLegacy: false,
        saleDate: {
          gte: firstDayOfMonth,
          lte: lastDayOfMonth,
        },
        status: { in: ['ACTIVE', 'CLOSED'] },
      },
    });

    const carsSoldTotal = await this.prisma.sale.count({
      where: {
        dealershipId,
        status: { in: ['ACTIVE', 'CLOSED'] },
      },
    });

    // Sort upcoming months chronologically
    const upcomingMonths = Array.from(upcomingMonthsMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month),
    );

    return {
      date: today,
      street_money: streetMoney,
      today: {
        collected: todayCollected,
        count: todayPayments.length,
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

    const activeSales = await this.prisma.sale.findMany({
      where: {
        dealershipId,
        status: 'ACTIVE',
      },
      include: {
        car: true,
        schedules: { orderBy: { number: 'asc' } },
        payments: {
          where: { isVoided: false },
        },
      },
    });

    const rows: any[] = [];

    for (const sale of activeSales) {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        sale.payments,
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

    const activeSales = await this.prisma.sale.findMany({
      where: {
        dealershipId,
        status: 'ACTIVE',
      },
      include: {
        car: true,
        schedules: { orderBy: { number: 'asc' } },
        payments: {
          where: { isVoided: false },
        },
      },
    });

    const rows: any[] = [];

    for (const sale of activeSales) {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        sale.payments,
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
}
