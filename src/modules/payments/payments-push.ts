import type { Payment, Sale } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
import type { SaleSummary } from '../../common/services/sale-summary.service.js';
import {
  formatDateString,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import { formatMoney } from '../../common/helpers/format.helper.js';

/** To'lov push-xabarlarini yuborish uchun vositalar (PaymentsService beradi). */
export type PaymentPushContext = {
  prisma: PrismaService;
  firebase: FirebaseService;
};

type PushSale = Pick<Sale, 'id' | 'type' | 'buyerName'>;

/** Bir shartnoma bo'yicha bugungi to'lovlar bitta bildirishnomaga yig'iladi (Android tag / collapse key). */
function pushGrouping(saleId: string, todayStr: string) {
  return {
    androidTag: `payment-${saleId}-${todayStr}`,
    collapseKey: `payment-${saleId}`,
  };
}

function methodLabel(raw?: string) {
  const method = raw?.toLowerCase();
  return method === 'card'
    ? 'Karta'
    : method === 'transfer'
      ? 'Oʻtkazma'
      : 'Naqd';
}

/** "To'lov qabul qilindi" xabari: qisman to'lov, shartnoma yopilishi yoki bugungi bir nechta to'lov. */
export async function sendPaymentReceivedPush(
  { prisma, firebase }: PaymentPushContext,
  dealershipId: string,
  sale: PushSale,
  amount: number,
  method?: string,
  payment?: Payment,
  excludeDeviceToken?: string,
  updatedSummary?: SaleSummary,
) {
  const devices = await prisma.deviceToken.findMany({
    where: {
      dealershipId,
      ...(excludeDeviceToken ? { token: { not: excludeDeviceToken } } : {}),
    },
  });

  const tokens = devices.map((d) => d.token);

  const todayStr = getTashkentToday();
  const todayDate = parseDateString(todayStr);

  const todayPayments = await prisma.payment.findMany({
    where: {
      saleId: sale.id,
      date: todayDate,
      isVoided: false,
    },
  });

  const paymentCount = todayPayments.length;
  const totalTodayAmount = todayPayments.reduce(
    (sum, p) => sum + Number(p.contractAmount ?? p.amount),
    0,
  );

  const isPlan = String(sale.type).toLowerCase() === 'plan';
  const partialItem =
    isPlan && updatedSummary?.schedule
      ? updatedSummary.schedule.find(
          (item) => item.covered > 0 && item.left > 0,
        )
      : null;

  const label = methodLabel(method);

  let title = 'Toʻlov qabul qilindi';
  let body = `${sale.buyerName} — ${formatMoney(amount)} (${label})`;

  if (partialItem) {
    title = 'Qisman toʻlov qabul qilindi';
    body = `${sale.buyerName} — ${formatMoney(amount)} (${label}). ${partialItem.number}-oy uchun qoldiq: ${formatMoney(partialItem.left)}`;
  } else if (updatedSummary?.is_closed) {
    title = 'Shartnoma toʻliq yopildi';
    body = `${sale.buyerName} — ${formatMoney(amount)} (${label}). Shartnoma toʻliq toʻlandi!`;
  } else if (paymentCount >= 2) {
    title = `${sale.buyerName}: ${paymentCount} ta toʻlov`;
    body = `Bugun jami ${formatMoney(totalTodayAmount)} toʻlandi`;
  }

  const notificationId = crypto.randomUUID();
  const notificationType = partialItem ? 'partial_payment' : 'payment';

  const pushData: Record<string, string> = {
    type: notificationType,
    sale_id: String(sale.id),
    notification_id: notificationId,
    screen: 'contract',
    is_partial: partialItem ? 'true' : 'false',
  };

  if (partialItem) {
    pushData.partial_month = String(partialItem.number);
    pushData.partial_left = String(partialItem.left);
  }

  if (payment) {
    pushData.payment_id = String(payment.id);
    pushData.amount = String(
      payment.contractAmount ?? payment.amount ?? amount,
    );

    pushData.receipt_number = String(payment.receiptNumber || '');
    pushData.date = payment.date ? formatDateString(payment.date) : todayStr;
  }

  const invalidTokens: string[] =
    tokens.length === 0
      ? []
      : await firebase.sendMulticast(
          tokens,
          title,
          body,
          pushData,
          pushGrouping(sale.id, todayStr),
        );

  if (invalidTokens.length > 0) {
    await prisma.deviceToken.deleteMany({
      where: { token: { in: invalidTokens } },
    });
  }

  await prisma.notification.create({
    data: {
      id: notificationId,
      dealershipId,
      type: notificationType,
      title,
      body,
      data: pushData,
    },
  });
}

/** "To'lov bekor qilindi" xabari barcha qurilmalarga. */
export async function sendPaymentVoidedPush(
  { prisma, firebase }: PaymentPushContext,
  dealershipId: string,
  sale: Pick<Sale, 'id' | 'buyerName'>,
  amount: bigint,
  reason: string,
) {
  const owners = await prisma.deviceToken.findMany({
    where: {
      dealershipId,
    },
  });

  const tokens = owners.map((d) => d.token);

  const todayStr = getTashkentToday();
  const title = 'To‘lov bekor qilindi';
  const body = `${sale.buyerName} — ${formatMoney(amount)}. Sabab: ${reason}`;

  const pushData = {
    type: 'payment_voided',
    screen: 'contract',
    sale_id: String(sale.id),
  };

  if (tokens.length > 0)
    await firebase.sendMulticast(
      tokens,
      title,
      body,
      pushData,
      pushGrouping(sale.id, todayStr),
    );

  await prisma.notification.create({
    data: {
      dealershipId,
      type: 'payment_voided',
      title,
      body,
      data: pushData,
    },
  });
}
