import type { Notification } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  formatPaidUntil,
  subscriptionDaysLeft,
} from '../auth/dealership-access.js';

/** Obuna tugashidan oldingi ogohlantirish turi (faqat salon egasiga — `OWNER_ONLY_NOTIFICATION_TYPES`). */
export const SUBSCRIPTION_EXPIRING_TYPE = 'subscription_expiring';

/** Tugashiga shuncha kun qolganda egasi ogohlantiriladi (0 — oxirgi kun). */
export const SUBSCRIPTION_REMINDER_DAYS: readonly number[] = [7, 3, 1, 0];

/** Egasining qurilmalariga push yuborib, bildirishnomani yozadigan funksiya (NotificationsService beradi). */
export type SendOwnerNotification = (
  dealershipId: string,
  type: string,
  title: string,
  body: string,
  data: Record<string, string>,
  dedupeKey: string,
) => Promise<Notification | null>;

export type SubscriptionReminderContext = {
  prisma: Pick<PrismaService, 'notification'>;
  sendOwnerNotification: SendOwnerNotification;
};

/**
 * Har bir chegara bir marta: diler + tugash sanasi + chegara. Obuna uzaytirilsa (yangi sana) —
 * yangi muddat oxirida ogohlantirishlar yana keladi.
 */
export function subscriptionReminderKey(
  dealershipId: string,
  paidUntil: Date,
  daysLeft: number,
): string {
  const [dd, mm, yyyy] = formatPaidUntil(paidUntil).split('.');
  return `subscription:${dealershipId}:${yyyy}-${mm}-${dd}:${daysLeft}`;
}

/** Push va ro'yxat matni. */
export function subscriptionReminderText(daysLeft: number, paidUntil: Date) {
  const date = formatPaidUntil(paidUntil);
  const when =
    daysLeft <= 0
      ? `bugun (${date})`
      : daysLeft === 1
        ? `ertaga (${date})`
        : `${daysLeft} kundan keyin (${date})`;
  return {
    title: daysLeft <= 0 ? 'Obuna bugun tugaydi' : 'Obuna muddati tugayapti',
    body: `Obunangiz ${when} tugaydi. Uzaytirish uchun administrator bilan bogʻlaning.`,
  };
}

/**
 * Obuna tugashiga 7, 3, 1 va 0 kun qolganda salon egasiga ogohlantirish (push + bildirishnoma).
 * Boshqa kunlarda hech narsa qilmaydi; yuborilgan chegara qayta yuborilmaydi (`dedupeKey`).
 * Yuborilgan bo'lsa — yozuv, aks holda `null`.
 */
export async function processSubscriptionReminder(
  ctx: SubscriptionReminderContext,
  dealershipId: string,
  paidUntil: Date,
  now: Date = new Date(),
): Promise<Notification | null> {
  const daysLeft = subscriptionDaysLeft(paidUntil, now);
  if (now.getTime() > paidUntil.getTime()) return null; // tugagan — 403, ogohlantirish kech
  if (!SUBSCRIPTION_REMINDER_DAYS.includes(daysLeft)) return null;

  const dedupeKey = subscriptionReminderKey(dealershipId, paidUntil, daysLeft);
  const existing = await ctx.prisma.notification.findUnique({
    where: { dedupeKey },
  });
  if (existing) return null;

  const { title, body } = subscriptionReminderText(daysLeft, paidUntil);
  const [dd, mm, yyyy] = formatPaidUntil(paidUntil).split('.');
  return ctx.sendOwnerNotification(
    dealershipId,
    SUBSCRIPTION_EXPIRING_TYPE,
    title,
    body,
    {
      type: SUBSCRIPTION_EXPIRING_TYPE,
      screen: 'notifications',
      paid_until: `${yyyy}-${mm}-${dd}`,
      days_left: String(daysLeft),
    },
    dedupeKey,
  );
}
