import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import {
  formatDateString,
  getTashkentToday,
  isDateDueToday,
} from '../../common/helpers/tashkent-date.helper.js';
import { formatOverdueItem } from '../../common/helpers/format.helper.js';

@Injectable()
export class ClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
  ) {}

  /**
   * 5.4. GET /clients
   * Mijozlar roʻyxati: oxirgi faollik boʻyicha tartiblangan
   * Optimized single-query with no N+1 query overhead
   */
  async getClients(dealershipId: string) {
    const today = getTashkentToday();

    const sales = await this.prisma.sale.findMany({
      where: {
        dealershipId,
        status: { in: ['ACTIVE', 'CLOSED'] },
      },
      include: {
        car: true,
        schedules: { orderBy: { number: 'asc' } },
        payments: {
          where: { isVoided: false },
          orderBy: { date: 'asc' },
        },
      },
    });

    const salesWithSummary = sales.map((sale) => {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        sale.payments,
        today,
      );

      const lastPayment =
        sale.payments.length > 0
          ? sale.payments[sale.payments.length - 1]
          : null;
      const lastActivity = lastPayment
        ? formatDateString(lastPayment.date)
        : formatDateString(sale.saleDate);

      return {
        sale_id: sale.id,
        buyer_name: sale.buyerName,
        buyer_phone: sale.buyerPhone,
        car: {
          model: sale.car.model,
          plate: sale.car.plate,
        },
        remaining: summary.remaining,
        is_overdue: summary.is_overdue,
        last_activity: lastActivity,
      };
    });

    // Sort by last_activity descending
    return salesWithSummary.sort((a, b) =>
      b.last_activity.localeCompare(a.last_activity),
    );
  }

  /**
   * 5.4. GET /debtors
   * Qarzdorlar: overdue (kechikkanlar) va due_today (bugun to'lov kuni)
   */
  async getDebtors(dealershipId: string) {
    const today = getTashkentToday();

    const sales = await this.prisma.sale.findMany({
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

    const overdueList: any[] = [];
    const dueTodayList: any[] = [];
    let overdueTotal = 0;

    for (const sale of sales) {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        sale.payments,
        today,
      );

      // 1. Overdue check
      if (summary.is_overdue && summary.overdue_amount > 0) {
        overdueTotal += summary.overdue_amount;
        overdueList.push(
          formatOverdueItem(sale, summary.overdue_amount, summary.overdue_days),
        );
      }

      // 2. Due today check: schedule item where due_date == today and left > 0
      const itemDueToday = summary.schedule.find(
        (item) => isDateDueToday(item.due_date, today) && item.left > 0,
      );

      if (itemDueToday) {
        dueTodayList.push({
          sale_id: sale.id,
          buyer_name: sale.buyerName,
          buyer_phone: sale.buyerPhone,
          car: {
            model: sale.car.model,
            plate: sale.car.plate,
          },
          amount: itemDueToday.left,
        });
      }
    }

    // Sort overdue by overdue_days descending (eng ko'p kechikkan birinchi)
    overdueList.sort((a, b) => b.overdue_days - a.overdue_days);

    return {
      overdue_count: overdueList.length,
      overdue_total: overdueTotal,
      overdue: overdueList,
      due_today: dueTodayList,
    };
  }
}
