/**
 * Loglarga maxfiy ma'lumot tushmasligi uchun: token, PIN/parol, pasport raqami/JSHSHIR, FCM tokenlar.
 * So'rov tanasi va sarlavhalari umuman loglanmaydi; bu yordamchilar yo'l (path) va xato matnlari uchun.
 */

/** Maxfiy maydon nomlari (JSON `"key": "..."` va Prisma `key: "..."` ko'rinishlarida). */
const SECRET_KEYS =
  '(?:password|old_password|new_password|passwordHash|password_hash|pin|token|access_token|refresh_token|tokenHash|token_hash|authorization|[A-Za-z_]*passport[A-Za-z_]*|[A-Za-z_]*Passport[A-Za-z_]*|passport_pinfl|passportPinfl|pinfl)';

const KEY_VALUE_RE = new RegExp(
  `("?${SECRET_KEYS}"?\\s*[:=]\\s*)("(?:[^"\\\\]|\\\\.)*"|'[^']*'|[^\\s,}\\]]+)`,
  'gi',
);
const JWT_RE = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;

/** Matndan tokenlar va maxfiy maydon qiymatlarini olib tashlaydi. */
export function redactSecrets(text: string): string {
  return String(text)
    .replace(JWT_RE, '[JWT]')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(KEY_VALUE_RE, '$1[REDACTED]');
}

/**
 * So'rov yo'li loglar uchun: so'rov satri (`?...`) tashlanadi (qidiruvda pasport/telefon bo'lishi mumkin),
 * juda uzun segmentlar (FCM qurilma tokeni `DELETE /devices/<token>` kabi) `[redacted]` bilan almashtiriladi.
 */
export function safeLogPath(url: string): string {
  const path = String(url || '').split('?')[0];
  return path
    .split('/')
    .map((seg) => (seg.length > 64 ? '[redacted]' : seg))
    .join('/');
}

/**
 * Xato matni loglar uchun. Prisma xatolarida birinchi qatordan keyin so'rov argumentlari (pasport,
 * telefon, summalar) chiqadi — faqat birinchi qator va kod qoldiriladi.
 */
export function safeErrorMessage(err: unknown): string {
  const e = err as { name?: string; code?: string; message?: string } | null;
  const message = String(e?.message ?? err ?? '');
  if (e?.name?.startsWith('PrismaClient')) {
    const first = message
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    return redactSecrets(`${e.name}${e.code ? ` ${e.code}` : ''}: ${first ?? ''}`);
  }
  return redactSecrets(message);
}

/** Stack trace: xabar qismi tozalanadi, fayl/qator ma'lumoti qoladi. */
export function safeErrorStack(err: unknown): string | undefined {
  const e = err as { stack?: string; message?: string } | null;
  if (!e?.stack) return undefined;
  const frames = e.stack
    .split('\n')
    .filter((l) => /^\s+at\s/.test(l))
    .join('\n');
  return `${safeErrorMessage(err)}\n${frames}`;
}
