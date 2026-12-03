import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  getTashkentTime,
  getTashkentToday,
} from '../../common/helpers/tashkent-date.helper.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { DevicesService } from '../devices/devices.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { GetNotificationsDto } from './dto/get-notifications.dto.js';
import {
  parsePagination,
  buildPaginatedResult,
} from '../../common/helpers/pagination.helper.js';
import {
  formatNotification,
  groupPaymentNotifications,
} from './notifications-format.js';
import { processDealershipReminders } from './notifications-reminders.js';
import {
  loginLockAlertText,
  type LoginLockAlert,
} from '../auth/auth-lockout.js';

/**
 * S-9: faqat salon egasiga tegishli bildirishnoma turlari — xodim ro'yxatida, sonida ko'rinmaydi,
 * uni o'qilgan qila olmaydi; push faqat egasining qurilmalariga.
 */
export const OWNER_ONLY_NOTIFICATION_TYPES = ['login_locked'];

/** Xodim uchun filtr (egasiga — cheklovsiz). */
function audienceWhere(forStaff: boolean) {
  return forStaff ? { type: { notIn: OWNER_ONLY_NOTIFICATION_TYPES } } : {};
}

/**
 * Bildirishnomalar: ro'yxat, o'qilgan deb belgilash va kunlik eslatmalar (cron).
 * Javob formati va to'lovlarni guruhlash `notifications-format`,
 * eslatmalarni hisoblash `notifications-reminders` faylida.
 */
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
    forStaff = false,
  ) {
    const { page, limit, skip } = parsePagination(query);
    const where = { dealershipId, ...audienceWhere(forStaff) };

    const [items, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        // P-11: bir xil `sent_at` da `id` hal qiladi — sahifalar orasida takror/yo'qolish yo'q.
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),

      this.prisma.notification.count({ where }),

      this.countUnread(dealershipId, forStaff),
    ]);

    const formatted = items.map(formatNotification);

    const result =
      query.group === 'payments'
        ? (() => {
            const groupedResult = groupPaymentNotifications(formatted);
            return buildPaginatedResult(
              groupedResult,
              groupedResult.length,
              page,
              limit,
            );
          })()
        : buildPaginatedResult(formatted, total, page, limit);

    // Qo'ng'iroqcha belgisi uchun: barcha o'qilmaganlar soni (faqat yuklangan sahifa emas).
    return { ...result, meta: { ...result.meta, unread_count: unreadCount } };
  }

  /**
   * GET /notifications/unread-count
   * O'qilmagan bildirishnomalar soni — ro'yxatni yuklamasdan belgini yangilash uchun.
   */
  async getUnreadCount(dealershipId: string, forStaff = false) {
    return { unread_count: await this.countUnread(dealershipId, forStaff) };
  }

  private countUnread(dealershipId: string, forStaff = false) {
    return this.prisma.notification.count({
      where: { dealershipId, readAt: null, ...audienceWhere(forStaff) },
    });
  }

  /**
   * 5.7. POST /notifications/:id/read
   * Bildirishnomani ochganda o'qilgan deb belgilash
   */
  async markAsRead(dealershipId: string, id: string, forStaff = false) {
    const notification = await this.prisma.notification.findFirst({
      where: { id, dealershipId, ...audienceWhere(forStaff) },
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
  async markAllAsRead(dealershipId: string, forStaff = false) {
    const result = await this.prisma.notification.updateMany({
      where: { dealershipId, readAt: null, ...audienceWhere(forStaff) },
      data: { readAt: new Date() },
    });

    return {
      updated: result.count,
      marked_count: result.count,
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

      // Bloklangan yoki obunasi tugagan dilerlarga eslatma yuborilmaydi.
      const dealerships = await this.prisma.dealership.findMany({
        where: {
          reminderEnabled: true,
          isActive: true,
          status: 'ACTIVE',
          OR: [{ paidUntil: null }, { paidUntil: { gt: new Date() } }],
        },
        select: { id: true, reminderTime: true },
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
    } catch (error) {
      this.logger.error(
        'Error in handleDailyReminders cron:',
        (error as Error).message,
      );
    }
  }

  /**
   * Kunlik bildirishnomalarni hisoblash va dilerga yuborish
   */
  async processDealershipReminders(dealershipId: string, today: string) {
    return processDealershipReminders(
      {
        prisma: this.prisma,
        summaryService: this.summaryService,
        sendAndSaveNotification: this.sendAndSaveNotification.bind(this),
      },
      dealershipId,
      today,
    );
  }

  /**
   * S-1: raqam ko'p xato PIN tufayli bloklandi — salon egasiga push (qurilma bo'lsa) va ilova ichidagi
   * bildirishnoma (`type: login_locked`). Bitta blok uchun bitta yozuv (dedupe — blok tugash payti).
   */
  async notifyLoginLocked(alert: LoginLockAlert) {
    const { title, body } = loginLockAlertText(alert);
    const who = alert.who.kind === 'owner' ? 'owner' : 'staff';
    const until = new Date(alert.lockedUntil).getTime();
    return this.sendAndSaveNotification(
      alert.dealershipId,
      'login_locked',
      title,
      body,
      { type: 'login_locked', who },
      `login_locked:${alert.dealershipId}:${who}:${until}`,
      true,
      'owner',
    );
  }

  /**
   * Push xabar yuborish va bildirishnomani DB ga saqlash.
   * `sendPush: false` — faqat ilovadagi ro'yxatga yoziladi (masalan, har bir qarzdor bo'yicha kunlik yozuv).
   */
  private async sendAndSaveNotification(
    dealershipId: string,
    type: string,
    title: string,
    body: string,
    data: Record<string, string>,
    dedupeKey?: string,
    sendPush = true,
    audience: 'all' | 'owner' = 'all',
  ) {
    const notificationId = crypto.randomUUID();
    const finalData = {
      ...data,
      notification_id: notificationId,
    };

    // 1. Dilerning barcha faol qurilma tokenlarini olish
    const tokens = !sendPush
      ? []
      : audience === 'owner'
        ? await this.devicesService.getOwnerTokens(dealershipId)
        : await this.devicesService.getDealershipTokens(dealershipId);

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
