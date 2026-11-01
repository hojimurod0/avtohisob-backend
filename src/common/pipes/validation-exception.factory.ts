import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

/** Ro'yxat ichidagi element uchun foydalanuvchiga tushunarli nom ("schedule[7]" → "8-oy"). */
const ITEM_LABELS: Record<string, (n: number) => string> = {
  schedule: (n) => `${n}-oy`,
};

/** Har bir maydon uchun faqat birinchi xato; ichki obyekt yo'li ("car.", "sale.") ko'rsatilmaydi. */
function flatten(errors: ValidationError[], parentKey?: string): string[] {
  return errors.flatMap((error) => {
    const isIndex = /^\d+$/.test(error.property);
    const label =
      isIndex && parentKey
        ? (ITEM_LABELS[parentKey]?.(Number(error.property) + 1) ??
          `${Number(error.property) + 1}-qator`)
        : null;

    // Bo'sh maydonda avval "kiritilishi shart" ko'rsatiladi, keyin boshqa qoidalar.
    const c = error.constraints;
    const own = c ? (c.isNotEmpty ?? c.isDefined ?? Object.values(c)[0]) : null;
    const nested = flatten(error.children ?? [], error.property).map((m) =>
      label ? `${label}: ${m}` : m,
    );
    return own ? [own, ...nested] : nested;
  });
}

/**
 * ValidationPipe uchun: xatolar bitta tushunarli ro'yxat bo'lib qaytadi (takrorlarsiz).
 * Masalan: ["8-oy: Summa butun son (dollar) boʻlishi kerak", "Telefon raqami noto‘g‘ri ..."].
 */
export function validationExceptionFactory(errors: ValidationError[]) {
  return new BadRequestException({
    code: 'VALIDATION_ERROR',
    message: [...new Set(flatten(errors))],
  });
}
