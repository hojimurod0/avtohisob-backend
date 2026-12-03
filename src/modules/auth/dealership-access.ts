import { ForbiddenException } from '@nestjs/common';

/**
 * Diler (avtosalon) tizimdan foydalana oladimi: server egasi CLI orqali bloklagan
 * yoki obuna muddati (`paidUntil`) o'tgan bo'lsa — 403. Ma'lumotlari o'chmaydi:
 * blokdan chiqarilgach yoki muddat uzaytirilgach hammasi joyida.
 *
 * Tekshiruv uch joyda: login, refresh va JWT strategiyasi (har bir so'rovda).
 */
export interface DealershipAccessState {
  status?: string | null;
  paidUntil?: Date | null;
}

export const DEALERSHIP_BLOCKED = 'DEALERSHIP_BLOCKED';
export const SUBSCRIPTION_EXPIRED = 'SUBSCRIPTION_EXPIRED';

export const DEALERSHIP_BLOCKED_MESSAGE =
  'Avtosalon akkaunti vaqtincha bloklangan. Maʼlumotlaringiz saqlangan — administrator bilan bogʻlaning';

/** `paidUntil` ni Toshkent vaqti bilan KUN.OY.YIL ko'rinishida. */
export function formatPaidUntil(paidUntil: Date): string {
  const t = new Date(paidUntil.getTime() + 5 * 60 * 60 * 1000);
  const dd = String(t.getUTCDate()).padStart(2, '0');
  const mm = String(t.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${t.getUTCFullYear()}`;
}

export function subscriptionExpiredMessage(paidUntil: Date): string {
  return `Obuna muddati ${formatPaidUntil(paidUntil)} kuni tugagan. Maʼlumotlaringiz saqlangan — davom ettirish uchun administrator bilan bogʻlaning`;
}

/** Obuna muddati o'tganmi (`paidUntil` yo'q bo'lsa — cheklanmagan). */
export function isSubscriptionExpired(
  paidUntil: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  return !!paidUntil && now.getTime() > paidUntil.getTime();
}

/** Kirish taqiqlangan bo'lsa — tayyor 403 xatosi, aks holda `null`. */
export function dealershipAccessError(
  d: DealershipAccessState,
  now: Date = new Date(),
): ForbiddenException | null {
  if (d.status === 'BLOCKED') {
    return new ForbiddenException({
      code: DEALERSHIP_BLOCKED,
      message: DEALERSHIP_BLOCKED_MESSAGE,
    });
  }
  if (d.paidUntil && isSubscriptionExpired(d.paidUntil, now)) {
    return new ForbiddenException({
      code: SUBSCRIPTION_EXPIRED,
      message: subscriptionExpiredMessage(d.paidUntil),
    });
  }
  return null;
}

export function assertDealershipAccess(
  d: DealershipAccessState,
  now: Date = new Date(),
): void {
  const err = dealershipAccessError(d, now);
  if (err) throw err;
}

/** Ilovalarga: obuna tugash sanasi (YYYY-MM-DD, Toshkent) va qolgan kunlar. Muddatsiz bo'lsa `null`. */
export function subscriptionInfo(
  paidUntil: Date | null | undefined,
  now: Date = new Date(),
): { paid_until: string; days_left: number } | null {
  if (!paidUntil) return null;
  const [dd, mm, yyyy] = formatPaidUntil(paidUntil).split('.');
  const days = Math.ceil(
    (paidUntil.getTime() - now.getTime()) / (24 * 60 * 60 * 1000),
  );
  return { paid_until: `${yyyy}-${mm}-${dd}`, days_left: Math.max(0, days) };
}
