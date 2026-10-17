import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  formatDateString,
  getTashkentTime,
  getTashkentToday,
  isDateDueToday,
} from '../../common/helpers/tashkent-date.helper.js';
import { formatMoney } from '../../common/helpers/format.helper.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { DevicesService } from '../devices/devices.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly firebase: FirebaseService,
    private readonly devicesService: DevicesService,
    private readonly summaryService: SaleSummaryService,
  ) {}

  /**
   * 5.7. GET /notifications?page=1&limit=20
   */
  async getNotifications(
    dealershipId: number,
    page: number = 1,
    limit: number = 20,
  ) {
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where: { dealershipId },
        orderBy: { sentAt: 'desc' },
        skip,
        take: limit,
      }),

      this.prisma.notification.count({
        where: { dealershipId },
      }),
    ]);

    return {
      data: items.map((n) => ({
        id: n.id,
        dealership_id: n.dealershipId,
        user_id: n.userId,
        type: n.type,
        title: n.title,
        body: n.body,
        data: n.data,
        sent_at: n.sentAt,
        read_at: n.readAt,
      })),
      meta: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * 5.7. POST /notifications/:id/read
   */
  async markAsRead(dealershipId: number, id: number) {
    const notification = await this.prisma.notification.findFirst({
      where: { id, dealershipId },
    });

    if (!notification) {
      throw new NotFoundException({
        code: 'NOTIFICATION_NOT_FOUND',
        message: 'Bildirishnoma topilmadi',
      });
    }

    const updated = await this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
    });

    return {
      id: updated.id,
      read_at: updated.readAt,
    };
  }

  /**
   * 7.2. Automated Cron job: runs every 5 minutes
   * Checks reminder_time for each dealership and sends daily reminders
   */
  @Cron('*/5 * * * *')
  async handleDailyReminders() {
    try {
      const { hours, minutes } = getTashkentTime();
      const today = getTashkentToday();
      const currentTotalMinutes = hours * 60 + minutes;

      const dealerships = await this.prisma.dealership.findMany({
        where: { reminderEnabled: true },
      });

      for (const dealer of dealerships) {
        const [rHours, rMinutes] = dealer.reminderTime.split(':').map(Number);
        const dealerTotalMinutes = rHours * 60 + rMinutes;

        // Check if current time falls within this 5-minute window (0 to 4 minutes difference)
        const diff = currentTotalMinutes - dealerTotalMinutes;
        if (diff >= 0 && diff < 5) {
          await this.processDealershipReminders(dealer.id, today);
        }
      }
    } catch (error: any) {
      this.logger.error('Error in handleDailyReminders cron:', error.message);
    }
  }

  async processDealershipReminders(dealershipId: number, today: string) {
    // 1. Fetch active sales with car and payments
    const sales = await this.prisma.sale.findMany({
      where: {
        dealershipId,
        status: 'ACTIVE',
      },
      include: {
        car: true,
        payments: true,
      },
    });

    const activeSalesWithSummary = sales.map((sale) => {
      const summary = this.summaryService.calculateSaleSummary(
        sale,
        sale.payments,
        today,
      );
      return { sale, summary };
    });

    // 2. Process promise_today
    await this.processPromiseReminders(
      dealershipId,
      today,
      activeSalesWithSummary,
    );

    // 3. Process daily_due
    await this.processDailyDueReminders(
      dealershipId,
      today,
      activeSalesWithSummary,
    );

    // 4. Process daily_overdue
    await this.processDailyOverdueReminders(
      dealershipId,
      today,
      activeSalesWithSummary,
    );
  }

  private async processPromiseReminders(
    dealershipId: number,
    today: string,
    salesData: Array<{ sale: any; summary: any }>,
  ) {
    for (const { sale, summary } of salesData) {
      if (sale.promiseDate) {
        const pDateStr = formatDateString(sale.promiseDate);
        if (pDateStr === today && summary.remaining > 0) {
          const dedupeKey = `daily:promise:${dealershipId}:${sale.id}:${today}`;
          const existing = await this.prisma.notification.findUnique({
            where: { dedupeKey },
          });

          if (!existing) {
            const title = `${sale.buyerName} bugun to'lashga va'da bergan`;
            const body = `Qarz: ${formatMoney(summary.remaining)}`;
            const pushData = {
              type: 'promise_today',
              screen: 'contract',
              sale_id: String(sale.id),
            };

            await this.sendAndSaveNotification(
              dealershipId,
              'promise_today',
              title,
              body,
              pushData,
              dedupeKey,
            );
          }
        }
      }
    }
  }

  private async processDailyDueReminders(
    dealershipId: number,
    today: string,
    salesData: Array<{ sale: any; summary: any }>,
  ) {
    const dedupeKey = `daily:due:${dealershipId}:${today}`;
    const existing = await this.prisma.notification.findUnique({
      where: { dedupeKey },
    });
    if (existing) return;

    // Find items due today
    const dueItems: Array<{ buyerName: string; amount: number }> = [];

    for (const { sale, summary } of salesData) {
      for (const item of summary.schedule) {
        if (isDateDueToday(item.due_date, today) && item.left > 0) {
          dueItems.push({
            buyerName: sale.buyerName,
            amount: item.left,
          });
          break;
        }
      }
    }

    if (dueItems.length === 0) return;

    const count = dueItems.length;
    const title = `Bugun ${count} kishi to'lashi kerak`;

    const top3 = dueItems.slice(0, 3);
    const lines = top3.map(
      (item) => `${item.buyerName} — ${formatMoney(item.amount)}`,
    );

    if (count > 3) {
      lines.push(`va yana ${count - 3} kishi`);
    }

    const body = lines.join('\n');
    const pushData = {
      type: 'daily_due',
      screen: 'report',
    };

    await this.sendAndSaveNotification(
      dealershipId,
      'daily_due',
      title,
      body,
      pushData,
      dedupeKey,
    );
  }

  private async processDailyOverdueReminders(
    dealershipId: number,
    today: string,
    salesData: Array<{ sale: any; summary: any }>,
  ) {
    const dedupeKey = `daily:overdue:${dealershipId}:${today}`;
    const existing = await this.prisma.notification.findUnique({
      where: { dedupeKey },
    });
    if (existing) return;

    const overdueList = salesData
      .filter(({ summary }) => summary.overdue_amount > 0)
      .map(({ sale, summary }) => ({
        buyerName: sale.buyerName,
        days: summary.overdue_days,
        amount: summary.overdue_amount,
      }))
      .sort((a, b) => b.days - a.days);

    if (overdueList.length === 0) return;

    let title = '';
    let body = '';

    if (overdueList.length === 1) {
      const item = overdueList[0];
      title = `${item.buyerName}ning to'lovi kechikyapti`;
      body = `${item.days} kun · ${formatMoney(item.amount)}. Qo'ng'iroq qiling`;
    } else {
      const count = overdueList.length;
      title = `${count} kishining to'lovi kechikyapti`;

      const top3 = overdueList.slice(0, 3);
      const lines = top3.map(
        (item) =>
          `${item.buyerName} — ${item.days} kun, ${formatMoney(item.amount)}`,
      );

      if (count > 3) {
        lines.push(`va yana ${count - 3} kishi`);
      }

      const totalOverdue = overdueList.reduce(
        (acc, item) => acc + item.amount,
        0,
      );
      lines.push(`Jami ${formatMoney(totalOverdue)}`);
      body = lines.join('\n');
    }

    const pushData = {
      type: 'daily_overdue',
      screen: 'debtors',
    };

    await this.sendAndSaveNotification(
      dealershipId,
      'daily_overdue',
      title,
      body,
      pushData,
      dedupeKey,
    );
  }

  private async sendAndSaveNotification(
    dealershipId: number,
    type: string,
    title: string,
    body: string,
    data: Record<string, string>,
    dedupeKey?: string,
  ) {
    // 1. Get tokens for all active dealership users
    const tokens = await this.devicesService.getDealershipTokens(dealershipId);

    // 2. Send push if any devices are registered
    if (tokens.length > 0) {
      const invalidTokens = await this.firebase.sendMulticast(
        tokens,
        title,
        body,
        data,
      );
      if (invalidTokens.length > 0) {
        await this.devicesService.removeInvalidTokens(invalidTokens);
      }
    }

    // 3. Save to notifications table
    await this.prisma.notification.create({
      data: {
        dealershipId,
        type,
        title,
        body,
        data,
        dedupeKey: dedupeKey || null,
      },
    });

    this.logger.log(
      `[Dealership ${dealershipId}] Notification sent: ${type} - ${title}`,
    );
  }
}
