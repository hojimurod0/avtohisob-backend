import { registerDecorator, type ValidationOptions } from 'class-validator';

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const YM = /^(\d{4})-(\d{2})$/;

/** `YYYY-MM-DD` ko'rinishidagi va kalendarda haqiqatan bor sana (2026-02-30 emas). */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = YMD.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** `YYYY-MM` ko'rinishidagi oy. */
export function isCalendarMonth(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = YM.exec(value);
  if (!m) return false;
  const [y, mo] = [Number(m[1]), Number(m[2])];
  return y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12;
}

/**
 * Sana maydoni: `YYYY-MM-DD` va haqiqiy kalendar sanasi.
 * Noto'g'ri sana bazaga `Invalid Date` bo'lib tushib, 500 xato bermasligi uchun so'rov bosqichida 400 qaytariladi.
 */
export function IsCalendarDate({
  allowEmpty = false,
  ...options
}: ValidationOptions & {
  /** Ixtiyoriy maydon: bo'sh satr "berilmagan" deb qabul qilinadi (klientlar shunday yuboradi). */
  allowEmpty?: boolean;
} = {}) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isCalendarDate',
      target: object.constructor,
      propertyName,
      options: {
        message: 'Sana YYYY-MM-DD formatida va haqiqiy sana boʻlishi kerak',
        ...options,
      },
      validator: {
        validate: (value: unknown) =>
          (allowEmpty && value === '') || isCalendarDate(value),
      },
    });
}

/** Oy maydoni: `YYYY-MM`. */
export function IsCalendarMonth(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isCalendarMonth',
      target: object.constructor,
      propertyName,
      options: {
        message: 'Oy YYYY-MM formatida boʻlishi kerak',
        ...options,
      },
      validator: { validate: (value: unknown) => isCalendarMonth(value) },
    });
}
