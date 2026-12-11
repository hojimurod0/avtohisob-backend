import {
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';

export interface PhoneAttemptState {
  attempts: number;
  lockedUntil?: number;
  /** Hisob oynasi boshlangan payt (ms): oyna o'tgach hisob noldan boshlanadi. */
  firstAt?: number;
}

/**
 * Kirishda PIN taxmin qilishga qarshi uch qavat (4 xonali PIN — atigi 10 000 variant):
 *  1. telefon + IP: 5 xato → shu IP'dan shu raqamga 15 daqiqa blok (xotirada).
 *     Boshqa IP'dan kirayotgan haqiqiy egasiga ta'sir qilmaydi.
 *  2. IP: istalgan raqamlarga 20 xato → shu IP 15 daqiqa blok (raqamlarni ketma-ket sinashga qarshi).
 *  3. telefon (barcha IP'lardan, bazada `failedAttempts`/`lockedUntil`/`lockCount`): 15 urinish → blok.
 *     Blok O'SIB BORADI (S-1): 1-blok 15 daqiqa, 2-chisi 1 soat, keyingilari 24 soat — ko'p IP'li hujum
 *     sutkasiga ~45 urinishdan oshmaydi. Muvaffaqiyatli kirish yoki oxirgi blokdan 24 soat tinchlik bloklar
 *     sonini nolga tushiradi. Har blokda salon egasiga bildirishnoma yuboriladi. Begona odam egasini
 *     bloklab qo'ymasligi uchun refresh tokeni bor (ishonchli) qurilma raqam blokidan ozod.
 * Har urinish PIN tekshirilishidan OLDIN band qilinadi (xotirada sinxron, bazada bitta atomik UPDATE):
 * parallel so'rovlar bilan chegaradan oshib bo'lmaydi. PIN to'g'ri bo'lsa band qilingan urinish qaytariladi.
 * Xotiradagi hisoblar bitta jarayon uchun: PM2 `instances: 1` bilan ishlatiladi.
 */
/** Telefon+IP bo'yicha shuncha xato urinishdan keyin bloklanadi (parol almashtirishda — diler bo'yicha). */
export const MAX_FAILED_ATTEMPTS = 5;

/** Bitta IP'dan istalgan raqamlarga xato urinishlar chegarasi. */
export const MAX_FAILED_ATTEMPTS_PER_IP = 20;

/** Bitta raqamga barcha IP'lardan xato urinishlar chegarasi (bazada). */
export const MAX_FAILED_ATTEMPTS_PER_PHONE = 15;

/** Blok muddati va hisob oynasi: 15 daqiqa (xotiradagi qavatlar va raqamning birinchi bloki). */
export const LOCK_DURATION_MS = 15 * 60 * 1000;

/** Raqam bo'yicha ketma-ket bloklar muddati: 15 daqiqa → 1 soat → 24 soat (oxirgisi takrorlanadi). */
export const PHONE_LOCK_STEPS_MS = [
  LOCK_DURATION_MS,
  60 * 60 * 1000,
  24 * 60 * 60 * 1000,
] as const;

/** Oxirgi blok tugaganidan shuncha vaqt o'tsa, bloklar soni noldan boshlanadi. */
export const LOCK_COUNT_RESET_MS = 24 * 60 * 60 * 1000;

/** `previousLocks` ta blokdan keyingi navbatdagi blok muddati. */
export function phoneLockDurationMs(previousLocks: number): number {
  const i = Math.min(Math.max(0, previousLocks), PHONE_LOCK_STEPS_MS.length - 1);
  return PHONE_LOCK_STEPS_MS[i];
}

/** Telefon+IP bo'yicha xato urinishlar (xotirada). Kalit: `phoneIpKey(phone, ip)`. */
export const phoneAttemptsMap = new Map<string, PhoneAttemptState>();

/** IP bo'yicha xato urinishlar (xotirada). */
export const ipAttemptsMap = new Map<string, PhoneAttemptState>();

export function phoneIpKey(phone: string, ip: string): string {
  return `${phone}|${ip}`;
}

/**
 * Raqamning barcha IP'lardagi telefon+IP hisoblarini o'chiradi (admin blokni olganda yoki PIN tiklaganda).
 * IP bo'yicha hisoblar (`ipAttemptsMap`) tegilmaydi: ular boshqa raqamlarga hujumni ham cheklaydi.
 */
export function clearPhoneAttempts(phone: string) {
  const prefix = phoneIpKey(phone, '');
  for (const key of phoneAttemptsMap.keys()) {
    if (key.startsWith(prefix)) phoneAttemptsMap.delete(key);
  }
}

/** Hozir bloklangan bo'lsa — blok tugash payti (ms), aks holda `null`. */
export function lockedUntilOf(
  map: Map<string, PhoneAttemptState>,
  key: string,
  now: number,
): number | null {
  const lockedUntil = map.get(key)?.lockedUntil;
  return lockedUntil && now < lockedUntil ? lockedUntil : null;
}

/**
 * Xato urinishni hisoblaydi; chegaraga yetsa `LOCK_DURATION_MS` ga bloklaydi va `true` qaytaradi.
 * Blok tugagan yoki 15 daqiqalik oyna o'tgan bo'lsa hisob noldan boshlanadi.
 */
export function recordFailure(
  map: Map<string, PhoneAttemptState>,
  key: string,
  max: number,
  now: number,
): boolean {
  if (!map.has(key)) pruneAttempts(map, now);
  let cur = map.get(key);
  const expired =
    !cur ||
    (cur.lockedUntil !== undefined && cur.lockedUntil <= now) ||
    (cur.firstAt !== undefined && now - cur.firstAt > LOCK_DURATION_MS);
  if (expired) cur = { attempts: 0, firstAt: now };
  cur = cur!;
  cur.attempts += 1;
  if (cur.attempts >= max) cur.lockedUntil = now + LOCK_DURATION_MS;
  map.set(key, cur);
  return cur.lockedUntil !== undefined && cur.lockedUntil > now;
}

/** PIN to'g'ri chiqdi: oldindan band qilingan urinishni qaytaradi (shu urinish qo'ygan blok ham olinadi). */
export function releaseFailure(
  map: Map<string, PhoneAttemptState>,
  key: string,
  max: number,
) {
  const cur = map.get(key);
  if (!cur) return;
  cur.attempts = Math.max(0, cur.attempts - 1);
  if (cur.attempts === 0) map.delete(key);
  else if (cur.attempts < max) delete cur.lockedUntil;
}

export interface PhoneAttemptReservation {
  failedAttempts: number;
  lockedUntil: Date | null;
  /** Shu urinish bilan birga hisoblangan ketma-ket bloklar soni. */
  lockCount?: number;
}

/** Ishonchli qurilma: raqam hisobiga urinish yozilmaydi va raqam bloki tekshirilmaydi. */
export const TRUSTED_RESERVATION: PhoneAttemptReservation = {
  failedAttempts: 0,
  lockedUntil: null,
  lockCount: 0,
};

/** Shu band qilish bilan raqam hozirgina bloklandimi. */
export function justLocked(r: PhoneAttemptReservation, now: number): boolean {
  return !!r.lockedUntil && new Date(r.lockedUntil).getTime() > now;
}

/**
 * Bazada raqam uchun bitta urinishni atomik band qiladi (`failed_attempts + 1`, chegaraga yetsa blok).
 * Raqam hozir bloklangan bo'lsa `null`. Oldingi blok tugagan bo'lsa hisob 1 dan boshlanadi
 * (`locked_until` o'tgan vaqt bo'lib qoladi — u "bloklangan" degani emas, faqat `> now` bo'lsa blok).
 * Blok muddati `lock_count` bo'yicha o'sadi (`phoneLockDurationMs`); oxirgi blokdan 24 soat o'tgan
 * bo'lsa `lock_count` noldan. Hammasi bitta UPDATE ichida — parallel so'rovlar hisobni buzmaydi.
 * Vaqtlar `timestamp(3)` ustunlariga UTC ko'rinishida beriladi (Prisma ham shunday yozadi).
 */
export async function reservePhoneAttempt(
  prisma: Pick<PrismaService, '$queryRaw'>,
  dealershipId: string,
  now: number,
  max = MAX_FAILED_ATTEMPTS_PER_PHONE,
  table: 'dealerships' | 'staff' = 'dealerships',
): Promise<PhoneAttemptReservation | null> {
  // Jadval nomi faqat shu ikki qiymatdan (foydalanuvchi kiritmaydi).
  const tableSql = Prisma.raw(table === 'staff' ? '"staff"' : '"dealerships"');
  const ts = (ms: number) =>
    Prisma.sql`${new Date(ms).toISOString()}::timestamp(3)`;
  const nowTs = ts(now);
  // Oldingi blok tugagan (hisob hali chegarada): yangi oyna 1 dan. O'tgan blok vaqti `locked_until` da
  // saqlanib qoladi — undan 24 soatlik "unutish" hisoblanadi.
  const expired = Prisma.sql`("locked_until" IS NOT NULL AND "locked_until" <= ${nowTs} AND "failed_attempts" >= ${max})`;
  const nextFailed = Prisma.sql`(CASE WHEN ${expired} THEN 1 ELSE "failed_attempts" + 1 END)`;
  // Oxirgi blok 24 soatdan oldin tugagan bo'lsa — bloklar soni noldan.
  const prevLocks = Prisma.sql`(CASE WHEN "locked_until" IS NOT NULL AND "locked_until" <= ${ts(now - LOCK_COUNT_RESET_MS)} THEN 0 ELSE "lock_count" END)`;
  const rows = await prisma.$queryRaw<PhoneAttemptReservation[]>`
    UPDATE ${tableSql} SET
      "failed_attempts" = ${nextFailed},
      "lock_count" = CASE WHEN ${nextFailed} >= ${max} THEN ${prevLocks} + 1 ELSE ${prevLocks} END,
      "locked_until" = CASE
        WHEN ${nextFailed} >= ${max} THEN CASE
          WHEN ${prevLocks} <= 0 THEN ${ts(now + phoneLockDurationMs(0))}
          WHEN ${prevLocks} = 1 THEN ${ts(now + phoneLockDurationMs(1))}
          ELSE ${ts(now + phoneLockDurationMs(2))} END
        ELSE "locked_until" END
    WHERE "id" = ${dealershipId}
      AND ("locked_until" IS NULL OR "locked_until" <= ${nowTs})
    RETURNING "failed_attempts" AS "failedAttempts", "locked_until" AS "lockedUntil",
      "lock_count" AS "lockCount"`;
  return rows[0] ?? null;
}

/** Parol almashtirishda eski parolni taxmin qilishga qarshi: diler bo'yicha 5 xato → 15 daqiqa. */
export const changePasswordAttemptsMap = new Map<string, PhoneAttemptState>();

/** Xotirada kuzatiladigan raqamlar soni chegarasi (tasodifiy raqamlar bilan xotirani to'ldirib bo'lmasin). */
export const MAX_TRACKED_ATTEMPTS = 10_000;

/**
 * Xarita chegaraga yetganda: avval bloki tugagan yoki bloklanmagan yozuvlar, keyin eng eskilari o'chiriladi.
 * Hozir bloklangan raqamlar iloji boricha saqlanadi.
 */
export function pruneAttempts(
  map: Map<string, PhoneAttemptState>,
  now: number,
  max = MAX_TRACKED_ATTEMPTS,
) {
  if (map.size < max) return;
  for (const [key, state] of map) {
    if (!state.lockedUntil || state.lockedUntil <= now) map.delete(key);
  }
  for (const key of map.keys()) {
    if (map.size < max) break;
    map.delete(key);
  }
}

/** Blok tugashiga qolgan daqiqalar (kamida 1). */
export function remainingLockMinutes(lockedUntilMs: number, now: number) {
  return Math.max(1, Math.ceil((lockedUntilMs - now) / 60000));
}

/** Daqiqalarni o'qishga qulay ko'rinishda: "15 daqiqa", "1 soat", "2 soat 5 daqiqa". */
export function formatLockDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} daqiqa`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} soat ${m} daqiqa` : `${h} soat`;
}

/**
 * 429 TOO_MANY_ATTEMPTS javobi. `retryAfterSec` javobda `retry_after` va (filtr orqali)
 * `Retry-After` sarlavhasi bo'lib boradi — klient shuncha kutib qayta urinadi.
 */
export function tooManyAttempts(message: string, retryAfterSec?: number) {
  return new HttpException(
    {
      code: 'TOO_MANY_ATTEMPTS',
      message,
      ...(retryAfterSec
        ? { retry_after: Math.max(1, Math.ceil(retryAfterSec)) }
        : {}),
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/** Kirishda telefon raqami bloklangan: qolgan vaqt bilan. */
export function phoneLockedFor(minutes: number) {
  return tooManyAttempts(
    `Juda koʻp xato urinishlar. Telefon raqami ${formatLockDuration(minutes)}ga bloklandi`,
    minutes * 60,
  );
}

/** Hozirgina chegaraga yetildi: telefon `minutes` ga bloklandi (standart 15 daqiqa). */
export function phoneJustLocked(minutes = LOCK_DURATION_MS / 60000) {
  return phoneLockedFor(minutes);
}

/** IP bloklangan: shu IP'dan ko'p raqamlarga xato urinishlar bo'lgan. */
export function ipLockedFor(minutes: number) {
  return tooManyAttempts(
    `Juda koʻp xato urinishlar. ${formatLockDuration(minutes)}dan soʻng qayta urinib koʻring`,
    minutes * 60,
  );
}

/** Raqam bloklanganda salon egasiga yuboriladigan bildirishnoma (push bo'lmasa — ilova ichida). */
export interface LoginLockAlert {
  dealershipId: string;
  /** Kimning raqami: egasi yoki xodim (ismi bilan). */
  who: { kind: 'owner' } | { kind: 'staff'; name: string };
  lockedUntil: Date;
  now: number;
}

export type LoginLockNotifier = (alert: LoginLockAlert) => Promise<unknown>;

export function loginLockAlertText(a: LoginLockAlert) {
  const minutes = remainingLockMinutes(new Date(a.lockedUntil).getTime(), a.now);
  const target =
    a.who.kind === 'owner'
      ? 'Sizning raqamingiz'
      : `Xodim (${a.who.name}) raqami`;
  return {
    title: 'Shubhali kirish urinishlari',
    body:
      `${target} bilan koʻp marta notoʻgʻri PIN kiritildi. Kirish ${formatLockDuration(minutes)}ga bloklandi. ` +
      'Bu siz boʻlmasangiz, PIN kodni almashtiring.',
  };
}

export function invalidCredentials() {
  return new UnauthorizedException({
    code: 'INVALID_CREDENTIALS',
    message: 'Telefon yoki parol notoʻgʻri',
  });
}
