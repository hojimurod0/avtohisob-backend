import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import {
  formatDateString,
  getTashkentToday,
  isDateDueToday,
} from '../../common/helpers/tashkent-date.helper.js';
import { formatOverdueItem } from '../../common/helpers/format.helper.js';
import { loadSalesWithPaymentTotals } from '../../common/services/sale-summary.loader.js';

type OverdueItem = ReturnType<typeof formatOverdueItem>;

type DueTodayItem = {
  sale_id: string;
  buyer_name: string;
  buyer_phone: string;
  car: { model: string; plate: string };
  amount: number;
};

@Injectable()
export class ClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
  ) {}

  /**
   * 5.4. GET /clients
   * Mijozlar roʻyxati: oxirgi faollik boʻyicha tartiblangan
   * Sotuvlar (kerakli ustunlar) + to'lovlar yig'indisi — 2 ta parallel so'rov, N+1 yo'q.
   */
  async getClients(dealershipId: string) {
    const today = getTashkentToday();

    // Har to'lov o'rniga SQL'da jamlangan yig'indi va oxirgi to'lov sanasi (P-1).
    const sales = await loadSalesWithPaymentTotals(this.prisma, dealershipId, [
      'ACTIVE',
      'CLOSED',
    ]);

    const salesWithSummary = sales.map(({ sale, totals }) => {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        totals.payments,
        today,
      );

      const lastActivity = formatDateString(totals.lastDate ?? sale.saleDate);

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

    const sales = await loadSalesWithPaymentTotals(this.prisma, dealershipId, [
      'ACTIVE',
    ]);

    const overdueList: OverdueItem[] = [];
    const dueTodayList: DueTodayItem[] = [];
    let overdueTotal = 0;

    for (const { sale, totals } of sales) {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        totals.payments,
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
