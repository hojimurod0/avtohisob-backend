/**
 * Admin panel (server egasi) sozlamalari — faqat muhit o'zgaruvchilaridan:
 *   ADMIN_LOGIN          — kirish nomi;
 *   ADMIN_PASSWORD_HASH  — parolning bcrypt xeshi (`npm run admin:hash`);
 *   ADMIN_JWT_SECRET     — admin tokenlari kaliti (kamida 32 belgi, diler kalitlaridan boshqa);
 *   ADMIN_ALLOWED_IPS    — ixtiyoriy: vergul bilan IP'lar ro'yxati, boshqa IP'lardan /admin 404.
 * Alohida yoqish o'zgaruvchisi yo'q: uchalasi to'g'ri bo'lsa yoqiq, aks holda barcha /admin yo'llari 404.
 */
export interface AdminConfig {
  enabled: boolean;
  /** O'chiq bo'lsa — sababi (logga, maxfiy qiymatlarsiz). */
  reason?: string;
  login: string;
  passwordHash: string;
  jwtSecret: string;
  allowedIps: string[];
}

export const ADMIN_TOKEN_TTL_SEC = 12 * 60 * 60;
export const ADMIN_JWT_AUDIENCE = 'avtohisob-admin';
export const ADMIN_TOKEN_TYPE = 'admin';

const BCRYPT_HASH_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/** IPv4-mapped IPv6 (`::ffff:1.2.3.4`) → `1.2.3.4`. */
export function normalizeIp(ip: string | undefined | null): string {
  const s = String(ip ?? '').trim();
  return s.startsWith('::ffff:') ? s.slice(7) : s;
}

export function readAdminConfig(env: NodeJS.ProcessEnv = process.env): AdminConfig {
  const login = (env.ADMIN_LOGIN ?? '').trim();
  const passwordHash = (env.ADMIN_PASSWORD_HASH ?? '').trim();
  const jwtSecret = (env.ADMIN_JWT_SECRET ?? '').trim();
  const allowedIps = (env.ADMIN_ALLOWED_IPS ?? '')
    .split(',')
    .map((s) => normalizeIp(s))
    .filter(Boolean);
  const base = { login, passwordHash, jwtSecret, allowedIps };

  let reason: string | undefined;
  if (!login && !passwordHash && !jwtSecret) reason = 'ADMIN_* sozlanmagan';
  else if (!login) reason = 'ADMIN_LOGIN berilmagan';
  else if (!BCRYPT_HASH_RE.test(passwordHash)) {
    reason = "ADMIN_PASSWORD_HASH bcrypt xeshi emas (npm run admin:hash; .env da bir tirnoq ichida)";
  } else if (jwtSecret.length < 32) reason = 'ADMIN_JWT_SECRET kamida 32 belgi bo\'lishi kerak';
  else if (
    [env.JWT_ACCESS_TOKEN_SECRET_KEY, env.JWT_REFRESH_TOKEN_SECRET_KEY]
      .map((s) => (s ?? '').trim())
      .includes(jwtSecret)
  ) {
    reason = 'ADMIN_JWT_SECRET diler JWT kalitlaridan farq qilishi kerak';
  }

  return reason ? { enabled: false, reason, ...base } : { enabled: true, ...base };
}

let cached: AdminConfig | null = null;

/** Jarayon uchun bir marta o'qiladi (testlarda `resetAdminConfigCache`). */
export function adminConfig(): AdminConfig {
  if (!cached) cached = readAdminConfig();
  return cached;
}

export function resetAdminConfigCache() {
  cached = null;
}
