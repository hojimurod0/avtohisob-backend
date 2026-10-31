import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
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
import { GetNotificationsDto } from './dto/get-notifications.dto.js';
import {
  parsePagination,
  buildPaginatedResult,
} from '../../common/helpers/pagination.helper.js';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  /** Diler → eslatmalar oxirgi marta ishlangan kun (har 5 daqiqalik cron qayta hisoblamasin). */
  private readonly remindedOn = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly firebase: FirebaseService,
    private readonly devicesService: DevicesService,
    private readonly summaryService: SaleSummaryService,
  ) {}

  /**
   * 5.7. GET /notifications?page=1&limit=50
   * Ilovadagi qo'ng'iroqcha bildirishnomalar ro'yxati
   */
  async getNotifications(
    dealershipId: string,
    query: GetNotificationsDto = {},
  ) {
    const { page, limit, skip } = parsePagination(query);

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

    const formatted = items.map((n) => {
      const dataObj = (n.data as any) || {};
      const isRead = Boolean(n.readAt);
      const isoCreatedAt =
        n.sentAt instanceof Date
          ? n.sentAt.toISOString()
          : new Date(n.sentAt).toISOString();

      return {
        id: n.id,
        dealership_id: n.dealershipId,
        type: n.type,
        title: n.title,
        body: n.body,
        message: n.body,
        is_read: isRead,
        read_at: n.readAt,
        sale_id: dataObj.sale_id || null,
        created_at: isoCreatedAt,
        sent_at: isoCreatedAt,
        data: n.data,
      };
    });

    if (query.group === 'payments') {
      const groupedResult: any[] = [];
      const paymentGroups = new Map<string, any[]>();

      for (const item of formatted) {
        if (item.type === 'payment' && item.sale_id) {
          const sentDate = item.sent_at ? new Date(item.sent_at) : new Date();
          const dateStr = formatDateString(sentDate);
          const key = `${item.sale_id}:${dateStr}`;
          if (!paymentGroups.has(key)) {
            paymentGroups.set(key, []);
          }
          paymentGroups.get(key)!.push(item);
        }
      }

      const handledKeys = new Set<string>();

      for (const item of formatted) {
        if (item.type === 'payment' && item.sale_id) {
          const sentDate = item.sent_at ? new Date(item.sent_at) : new Date();
          const dateStr = formatDateString(sentDate);
          const key = `${item.sale_id}:${dateStr}`;

          if (handledKeys.has(key)) {
            continue;
          }
          handledKeys.add(key);

          const group = paymentGroups.get(key)!;
          const totalAmount = group.reduce((sum, g) => {
            const amt = Number(g.data?.amount) || 0;
            return sum + amt;
          }, 0);

          const itemsList = group.map((g) => ({
            id: g.data?.payment_id || g.id,
            amount: Number(g.data?.amount) || 0,
            date:
              g.data?.date ||
              (g.sent_at ? formatDateString(new Date(g.sent_at)) : ''),
            created_at: g.created_at,
            receipt_number: g.data?.receipt_number || '',
          }));

          groupedResult.push({
            id: group[0].id,
            type: 'payment_group',
            sale_id: item.sale_id,
            created_at: group[0].created_at,
            count: group.length,
            total: totalAmount,
            items: itemsList,
          });
        } else {
          groupedResult.push(item);
        }
      }

      return buildPaginatedResult(
        groupedResult,
        groupedResult.length,
        page,
        limit,
      );
    }

    return buildPaginatedResult(formatted, total, page, limit);
  }

  /**
   * 5.7. POST /notifications/:id/read
   * Bildirishnomani ochganda o'qilgan deb belgilash
   */
  async markAsRead(dealershipId: string, id: string) {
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
      is_read: true,
      read_at: updated.readAt,
    };
  }

  /**
   * POST /notifications/read-all
   * Barcha bildirishnomalarni o'qilgan deb belgilash
   */
  async markAllAsRead(dealershipId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { dealershipId, readAt: null },
      data: { readAt: new Date() },
    });

    return {
      updated: result.count,
      marked_count: result.count,
    };
  }

  /**
   * Sinov uchun push xabar yuborish
   */
  async sendTestPush(
    dealershipId?: string,
    targetToken?: string,
    title?: string,
    body?: string,
  ) {
    const testTitle = title || 'Avto Diller Sinov';
    const testBody =
      body ||
      'Firebase Cloud Messaging ulanishi muvaffaqiyatli ishga tushirildi!';
    const notificationId = crypto.randomUUID();
    const testData = {
      type: 'general',
      notification_id: notificationId,
      screen: 'notifications',
    };

    if (targetToken) {
      // Faqat shu dilerning o'z qurilmasiga: begona FCM tokenga ixtiyoriy matn yuborib bo'lmasin.
      const own = dealershipId
        ? await this.prisma.deviceToken.findFirst({
            where: { token: targetToken, dealershipId },
            select: { id: true },
          })
        : null;
      if (!own) {
        throw new NotFoundException({
          code: 'DEVICE_NOT_FOUND',
          message: 'Bu qurilma sizning hisobingizga ulanmagan',
        });
      }
      const result = await this.firebase.sendToDevice(
        targetToken,
        testTitle,
        testBody,
        testData,
      );

      if (result.invalidToken) {
        await this.devicesService.removeDevice(targetToken);
      }

      if (dealershipId) {
        await this.prisma.notification.create({
          data: {
            id: notificationId,
            dealershipId,
            type: 'general',
            title: testTitle,
            body: testBody,
            data: testData,
          },
        });
      }

      return {
        success: result.success,
        messageId: result.messageId,
        error: result.error,
        invalid_token_deleted: Boolean(result.invalidToken),
      };
    }

    if (!dealershipId) {
      throw new BadRequestException('Dealership ID yoki token berilishi shart');
    }

    const tokens = await this.devicesService.getDealershipTokens(dealershipId);
    if (tokens.length === 0) {
      return {
        success: false,
        message: 'Diler uchun roʻyxatdan oʻtgan qurilma tokeni topilmadi',
      };
    }

    const invalidTokens = await this.firebase.sendMulticast(
      tokens,
      testTitle,
      testBody,
      testData,
    );

    if (invalidTokens.length > 0) {
      await this.devicesService.removeInvalidTokens(invalidTokens);
    }

    await this.prisma.notification.create({
      data: {
        id: notificationId,
        dealershipId,
        type: 'general',
        title: testTitle,
        body: testBody,
        data: testData,
      },
    });

    return {
      success: true,
      sent_to_count: tokens.length - invalidTokens.length,
      invalid_tokens_count: invalidTokens.length,
    };
  }

  /**
   * 7.2. Automated Cron job: har 5 daqiqada tekshiradi
   * Har kuni soat 09:00 da (Toshkent vaqti) har bir dilerga xabarlar yuboriladi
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
        const [rHours, rMinutes] = (dealer.reminderTime || '09:00')
          .split(':')
          .map(Number);
        const dealerTotalMinutes = rHours * 60 + rMinutes;

        // Eslatma vaqti kelgan bo'lsa va bugun hali ishlanmagan bo'lsa — yuboriladi.
        // Server o'sha daqiqada o'chiq bo'lsa ham qayta yongach o'sha kuni yetkaziladi;
        // takroriy xabarlar dedupeKey (kun bo'yicha) orqali to'siladi.
        if (
          currentTotalMinutes >= dealerTotalMinutes &&
          this.remindedOn.get(dealer.id) !== today
        ) {
          await this.processDealershipReminders(dealer.id, today);
          this.remindedOn.set(dealer.id, today);
        }
      }
    } catch (error: any) {
      this.logger.error('Error in handleDailyReminders cron:', error.message);
    }
  }

  /**
   * Kunlik bildirishnomalarni hisoblash va dilerga yuborish
   */
  async processDealershipReminders(dealershipId: string, today: string) {
    // 1. Dilerning faol sotuv shartnomalarini olish
    const sales = await this.prisma.sale.findMany({
      where: {
        dealershipId,
        status: 'ACTIVE',
      },
      include: {
        car: true,
        payments: true,
        schedules: { orderBy: { number: 'asc' } },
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

    const overdueList = activeSalesWithSummary.filter(
      (s) => s.summary.overdue_amount > 0,
    );
    const dueTodayList = activeSalesWithSummary.filter((s) =>
      s.summary.schedule.some(
        (item) => isDateDueToday(item.due_date, today) && item.left > 0,
      ),
    );

    // 2. Bitta kunlik umumiy push xabarnoma (har bir qarzdor uchun 100 ta push spam bormasligi uchun)
    const summaryDedupeKey = `daily:push_summary:${dealershipId}:${today}`;
    const existingPushSummary = await this.prisma.notification.findUnique({
      where: { dedupeKey: summaryDedupeKey },
    });

    if (
      !existingPushSummary &&
      (overdueList.length > 0 || dueTodayList.length > 0)
    ) {
      const totalOverdue = overdueList.reduce(
        (sum, s) => sum + s.summary.overdue_amount,
        0,
      );

      let title = 'Kunlik eslatma';
      const parts: string[] = [];

      if (overdueList.length > 0) {
        if (overdueList.length === 1) {
          title = 'Kechikkan to‘lov';
          parts.push(
            `${overdueList[0].sale.buyerName} — ${formatMoney(totalOverdue)}, ${overdueList[0].summary.overdue_days} kun`,
          );
        } else {
          title = `Kechikkan to‘lovlar: ${overdueList.length} ta mijoz`;
          parts.push(`Jami qarzdorlik: ${formatMoney(totalOverdue)}`);
        }
      }

      if (dueTodayList.length > 0) {
        parts.push(`Bugun ${dueTodayList.length} ta mijoz to‘lov kuni`);
      }

      const body = parts.join('. ');
      const pushData = {
        type: 'daily_summary',
        screen: 'notifications',
        overdue_count: String(overdueList.length),
        due_today_count: String(dueTodayList.length),
      };

      await this.sendAndSaveNotification(
        dealershipId,
        'general',
        title,
        body,
        pushData,
        summaryDedupeKey,
      );
    }

    // 3. Ichki bildirishnomalar ro'yxatiga (qo'ng'iroqcha tarixi) individual saqlash
    await this.processDailyOverdueReminders(
      dealershipId,
      today,
      activeSalesWithSummary,
    );
    await this.processDailyDueReminders(
      dealershipId,
      today,
      activeSalesWithSummary,
    );
    await this.processPromiseReminders(
      dealershipId,
      today,
      activeSalesWithSummary,
    );
  }

  /**
   * Kechikkan to'lovlar bo'yicha push yuborish
   * Har bir mijoz uchun kuniga 1 marta
   */
  private async processDailyOverdueReminders(
    dealershipId: string,
    today: string,
    salesData: Array<{ sale: any; summary: any }>,
  ) {
    for (const { sale, summary } of salesData) {
      if (summary.overdue_amount > 0) {
        const dedupeKey = `daily:overdue:${dealershipId}:${sale.id}:${today}`;
        const existing = await this.prisma.notification.findUnique({
          where: { dedupeKey },
        });

        if (!existing) {
          const title = 'Kechikkan to‘lov';
          const body = `${sale.buyerName} — ${formatMoney(summary.overdue_amount)}, ${summary.overdue_days} kun`;
          const pushData = {
            type: 'overdue',
            sale_id: String(sale.id),
            screen: 'contract',
          };

          await this.sendAndSaveNotification(
            dealershipId,
            'overdue',
            title,
            body,
            pushData,
            dedupeKey,
          );
        }
      }
    }
  }

  /**
   * Bugun to'lashi kerak bo'lgan mijozlar bo'yicha push yuborish
   * Har bir mijoz uchun kuniga 1 marta
   */
  private async processDailyDueReminders(
    dealershipId: string,
    today: string,
    salesData: Array<{ sale: any; summary: any }>,
  ) {
    for (const { sale, summary } of salesData) {
      for (const item of summary.schedule) {
        if (isDateDueToday(item.due_date, today) && item.left > 0) {
          const dedupeKey = `daily:due_today:${dealershipId}:${sale.id}:${today}`;
          const existing = await this.prisma.notification.findUnique({
            where: { dedupeKey },
          });

          if (!existing) {
            const title = 'Bugungi to‘lov';
            const body = `${sale.buyerName} — ${formatMoney(item.left)}`;
            const pushData = {
              type: 'due_today',
              sale_id: String(sale.id),
              screen: 'contract',
            };

            await this.sendAndSaveNotification(
              dealershipId,
              'due_today',
              title,
              body,
              pushData,
              dedupeKey,
            );
          }
          break;
        }
      }
    }
  }

  /**
   * Bugun to'lashga va'da berganlar
   */
  private async processPromiseReminders(
    dealershipId: string,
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
            const title = 'Bugun to‘lov vaʼdasi';
            const body = `${sale.buyerName} bugun to‘lashga vaʼda bergan (qarz: ${formatMoney(summary.remaining)})`;
            const pushData = {
              type: 'due_today',
              sale_id: String(sale.id),
              screen: 'contract',
            };

            await this.sendAndSaveNotification(
              dealershipId,
              'due_today',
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

  /**
   * Push xabar yuborish va bildirishnomani DB ga saqlash
   */
  private async sendAndSaveNotification(
    dealershipId: string,
    type: string,
    title: string,
    body: string,
    data: Record<string, string>,
    dedupeKey?: string,
  ) {
    const notificationId = crypto.randomUUID();
    const finalData = {
      ...data,
      notification_id: notificationId,
    };

    // 1. Dilerning barcha faol qurilma tokenlarini olish
    const tokens = await this.devicesService.getDealershipTokens(dealershipId);

    // 2. Tokenlar mavjud bo'lsa, FCM orqali push yuborish
    if (tokens.length > 0) {
      const invalidTokens = await this.firebase.sendMulticast(
        tokens,
        title,
        body,
        finalData,
      );

      // Agar FCM UNREGISTERED yoki invalid desa, bazadan darhol tozalash
      if (invalidTokens.length > 0) {
        await this.devicesService.removeInvalidTokens(invalidTokens);
      }
    }

    // 3. Bildirishnomalar jadvaliga saqlash
    const saved = await this.prisma.notification.create({
      data: {
        id: notificationId,
        dealershipId,
        type,
        title,
        body,
        data: finalData,
        dedupeKey: dedupeKey || null,
      },
    });

    this.logger.log(
      `[Dealership ${dealershipId}] Notification yuborildi: ${type} - ${title}`,
    );

    return saved;
  }
}
