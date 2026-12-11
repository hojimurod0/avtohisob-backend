import type { Notification, Sale } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import type {
  SaleSummary,
  SaleSummaryService,
} from '../../common/services/sale-summary.service.js';
import { isDateDueToday } from '../../common/helpers/tashkent-date.helper.js';
import { formatMoney } from '../../common/helpers/format.helper.js';

/**
 * Bildirishnomani bazaga yozib, push yuboradigan funksiya (NotificationsService beradi).
 * Shu `dedupeKey` bilan yozuv allaqachon bo'lsa — `null` (push yuborilmaydi).
 */
export type SendAndSaveNotification = (
  dealershipId: string,
  type: string,
  title: string,
  body: string,
  data: Record<string, string>,
  dedupeKey?: string,
  sendPush?: boolean,
) => Promise<Notification | null>;

/** Kunlik eslatmalar uchun vositalar (NotificationsService beradi). */
export type RemindersContext = {
  prisma: PrismaService;
  summaryService: SaleSummaryService;
  sendAndSaveNotification: SendAndSaveNotification;
};

type SaleWithSummary = {
  sale: Pick<Sale, 'id' | 'buyerName'>;
  summary: SaleSummary;
};

/** Bugun to'lov kuni kelgan va hali to'liq yopilmagan oy bormi. */
function hasDueToday(summary: SaleSummary, today: string) {
  return summary.schedule.some(
    (item) => isDateDueToday(item.due_date, today) && item.left > 0,
  );
}

/** Kunlik umumiy push matni: kechikkanlar soni/summasi va bugun to'lov kuni kelganlar. */
export function buildDailySummaryMessage(
  overdueList: SaleWithSummary[],
  dueTodayCount: number,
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

  if (dueTodayCount > 0) {
    parts.push(`Bugun ${dueTodayCount} ta mijoz to‘lov kuni`);
  }

  return { title, body: parts.join('. ') };
}

/**
 * Kunlik bildirishnomalarni hisoblash va dilerga yuborish
 */
export async function processDealershipReminders(
  ctx: RemindersContext,
  dealershipId: string,
  today: string,
) {
  // 1. Dilerning faol sotuv shartnomalarini olish
  const sales = await ctx.prisma.sale.findMany({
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

  const activeSalesWithSummary: SaleWithSummary[] = sales.map((sale) => {
    const summary = ctx.summaryService.calculateSaleSummary(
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
    hasDueToday(s.summary, today),
  );

  // 2. Bitta kunlik umumiy push xabarnoma (har bir qarzdor uchun 100 ta push spam bormasligi uchun)
  const summaryDedupeKey = `daily:push_summary:${dealershipId}:${today}`;
  const existingPushSummary = await ctx.prisma.notification.findUnique({
    where: { dedupeKey: summaryDedupeKey },
  });

  if (
    !existingPushSummary &&
    (overdueList.length > 0 || dueTodayList.length > 0)
  ) {
    const { title, body } = buildDailySummaryMessage(
      overdueList,
      dueTodayList.length,
    );
    const pushData = {
      type: 'daily_summary',
      screen: 'notifications',
      overdue_count: String(overdueList.length),
      due_today_count: String(dueTodayList.length),
    };

    await ctx.sendAndSaveNotification(
      dealershipId,
      'general',
      title,
      body,
      pushData,
      summaryDedupeKey,
    );
  }

  // 3. Ichki bildirishnomalar ro'yxatiga (qo'ng'iroqcha tarixi) individual saqlash
  await processDailyOverdueReminders(
    ctx,
    dealershipId,
    today,
    activeSalesWithSummary,
  );
  await processDailyDueReminders(
    ctx,
    dealershipId,
    today,
    activeSalesWithSummary,
  );
}

/**
 * Kechikkan to'lovlar bo'yicha ilovadagi ro'yxatga yozish (push — faqat umumiy kunlik xabarda)
 * Har bir mijoz uchun kuniga 1 marta
 */
async function processDailyOverdueReminders(
  ctx: RemindersContext,
  dealershipId: string,
  today: string,
  salesData: SaleWithSummary[],
) {
  for (const { sale, summary } of salesData) {
    if (summary.overdue_amount > 0) {
      const dedupeKey = `daily:overdue:${dealershipId}:${sale.id}:${today}`;
      const existing = await ctx.prisma.notification.findUnique({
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

        await ctx.sendAndSaveNotification(
          dealershipId,
          'overdue',
          title,
          body,
          pushData,
          dedupeKey,
          false, // push faqat kunlik umumiy xabarda — har qarzdor uchun alohida emas
        );
      }
    }
  }
}

/**
 * Bugun to'lashi kerak bo'lgan mijozlar bo'yicha ilovadagi ro'yxatga yozish (push — faqat umumiy kunlik xabarda)
 * Har bir mijoz uchun kuniga 1 marta
 */
async function processDailyDueReminders(
  ctx: RemindersContext,
  dealershipId: string,
  today: string,
  salesData: SaleWithSummary[],
) {
  for (const { sale, summary } of salesData) {
    for (const item of summary.schedule) {
      if (isDateDueToday(item.due_date, today) && item.left > 0) {
        const dedupeKey = `daily:due_today:${dealershipId}:${sale.id}:${today}`;
        const existing = await ctx.prisma.notification.findUnique({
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

          await ctx.sendAndSaveNotification(
            dealershipId,
            'due_today',
            title,
            body,
            pushData,
            dedupeKey,
            false, // push faqat kunlik umumiy xabarda — har mijoz uchun alohida emas
          );
        }
        break;
      }
    }
  }
}
