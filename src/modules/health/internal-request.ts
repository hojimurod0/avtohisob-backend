import { timingSafeEqual } from 'crypto';

/** Loopback yoki xususiy tarmoq manzili (127.x, ::1, 10.x, 172.16–31.x, 192.168.x, fc00::/7). */
export function isInternalIp(raw: string | undefined | null): boolean {
  if (!raw) return false;
  const ip = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  if (ip === '::1' || ip.startsWith('127.')) return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  const m = /^172\.(\d{1,3})\./.exec(ip);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return /^f[cd][0-9a-f]{2}:/i.test(ip);
}

/**
 * `/health` ning batafsil javobi faqat ichkaridan: serverning o'zidan (curl localhost) yoki
 * `X-Health-Token` sarlavhasi HEALTH_TOKEN bilan mos kelsa (tashqi monitoring uchun).
 * nginx orqasida `req.ip` — haqiqiy mijoz IP'si (`trust proxy`), shuning uchun tashqi so'rov ichki bo'lib qolmaydi.
 */
export function isInternalRequest(
  req: { ip?: string; headers?: Record<string, unknown> },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const expected = env.HEALTH_TOKEN?.trim();
  const given = req.headers?.['x-health-token'];
  if (expected && expected.length >= 16 && typeof given === 'string') {
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return isInternalIp(req.ip);
}
