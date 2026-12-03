import type { Notification } from '@prisma/client';
import { formatDateString } from '../../common/helpers/tashkent-date.helper.js';

/** Bildirishnomaning `data` maydoni: push bilan birga yuborilgan satr qiymatlar. */
export type NotificationData = Record<string, string | undefined>;

export type FormattedNotification = ReturnType<typeof formatNotification>;

/** Bir shartnoma bo'yicha bir kundagi to'lov xabarlari bitta guruhga yig'iladi. */
export type PaymentNotificationGroup = {
  id: string;
  type: 'payment_group';
  sale_id: string;
  created_at: string;
  count: number;
  total: number;
  items: Array<{
    id: string;
    amount: number;
    date: string;
    created_at: string;
    receipt_number: string;
  }>;
};

export function formatNotification(n: Notification) {
  const data = n.data as NotificationData | null;
  const dataObj = data || {};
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
    data,
  };
}

function paymentGroupKey(item: FormattedNotification) {
  const sentDate = item.sent_at ? new Date(item.sent_at) : new Date();
  return `${item.sale_id}:${formatDateString(sentDate)}`;
}

/**
 * `?group=payments`: bir shartnoma bo'yicha bir kundagi to'lov xabarlari bitta `payment_group` bo'ladi,
 * boshqa xabarlar o'z o'rnida qoladi. Guruh birinchi xabar turgan joyga qo'yiladi.
 */
export function groupPaymentNotifications(
  formatted: FormattedNotification[],
): Array<FormattedNotification | PaymentNotificationGroup> {
  const groupedResult: Array<FormattedNotification | PaymentNotificationGroup> =
    [];
  const paymentGroups = new Map<string, FormattedNotification[]>();

  for (const item of formatted) {
    if (item.type === 'payment' && item.sale_id) {
      const key = paymentGroupKey(item);
      if (!paymentGroups.has(key)) {
        paymentGroups.set(key, []);
      }
      paymentGroups.get(key)!.push(item);
    }
  }

  const handledKeys = new Set<string>();

  for (const item of formatted) {
    if (item.type === 'payment' && item.sale_id) {
      const key = paymentGroupKey(item);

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

  return groupedResult;
}
