// Dilerlarni (avtosalonlarni) boshqarish CLI'si uchun sof yordamchilar: argumentlar, tekshiruvlar, formatlash.
// Baza bilan ishlash — dealers-db.mjs, ishga tushirish — ../dealers.mjs.
import { randomInt } from 'node:crypto';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

/** Toshkent vaqti UTC+5 (yozgi vaqt yo'q). */
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class CliError extends Error {}

/**
 * `create --phone +998.. --name "Salon" --pin 1234` → { _: ['create'], phone, name, pin }.
 * `--flag` qiymatsiz bo'lsa `true`. `--` dan keyingilar pozitsion.
 */
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) {
        out[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          out[a.slice(2)] = next;
          i++;
        } else {
          out[a.slice(2)] = true;
        }
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

/** Backend'dagi `normalizePhone` bilan bir xil, lekin faqat +998XXXXXXXXX ni qabul qiladi. */
export function normalizePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  let phone = '';
  if (digits.length === 12 && digits.startsWith('998')) phone = `+${digits}`;
  else if (digits.length === 9) phone = `+998${digits}`;
  if (!/^\+998\d{9}$/.test(phone)) {
    throw new CliError(`Telefon raqami noto'g'ri: "${raw}" (kutilgan: +998901234567)`);
  }
  return phone;
}

/** Ilova bilan bir xil qoida: aynan 4 ta raqam. */
export function validatePin(pin) {
  const s = String(pin ?? '');
  if (!/^\d{4}$/.test(s)) throw new CliError("PIN aynan 4 ta raqamdan iborat bo'lishi kerak");
  return s;
}

/** Tasodifiy 4 xonali PIN (0000–9999, kriptografik tasodif). */
export function generatePin() {
  return String(randomInt(0, 10000)).padStart(4, '0');
}

export function validateName(name) {
  const s = String(name ?? '').trim();
  if (s.length < 2 || s.length > 120) {
    throw new CliError("Salon nomi 2–120 belgi bo'lishi kerak (--name \"Salon nomi\")");
  }
  return s;
}

/** Diler identifikatori: UUID yoki telefon raqami. */
export function parseDealerRef(ref) {
  if (ref === undefined || ref === true || String(ref).trim() === '') {
    throw new CliError('Diler ko\'rsatilmagan: telefon raqami yoki ID bering');
  }
  const s = String(ref).trim();
  if (UUID_RE.test(s)) return { id: s.toLowerCase() };
  return { phone: normalizePhone(s) };
}

/** Toshkent bo'yicha `YYYY-MM-DD` kunining oxiri (23:59:59.999) — obuna shu kun oxirigacha amal qiladi. */
export function endOfTashkentDay(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd));
  if (!m) throw new CliError(`Sana noto'g'ri: "${ymd}" (kutilgan: YYYY-MM-DD)`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utc = Date.UTC(y, mo - 1, d, 23, 59, 59, 999);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new CliError(`Bunday sana yo'q: "${ymd}"`);
  }
  return new Date(utc - TASHKENT_OFFSET_MS);
}

/** Date → Toshkent bo'yicha `YYYY-MM-DD`. */
export function tashkentYmd(date) {
  return new Date(date.getTime() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Obuna muddati qiymati:
 *   `2027-01-31` — aniq kun oxirigacha;
 *   `+30d` / `+3m` — hozirgi muddatdan (o'tgan bo'lsa bugundan) shuncha kun/oy uzaytirish;
 *   `none` — cheklovsiz.
 * Natija: Date yoki null.
 */
export function resolvePaidUntil(value, current, now = new Date()) {
  const s = String(value ?? '').trim().toLowerCase();
  if (s === 'none' || s === 'cheksiz' || s === 'null') return null;
  const rel = /^\+(\d{1,4})([dm])$/.exec(s);
  if (rel) {
    const n = Number(rel[1]);
    if (n < 1) throw new CliError("Uzaytirish kamida +1 bo'lishi kerak");
    const base = current && current.getTime() > now.getTime() ? current : now;
    const baseYmd = tashkentYmd(base);
    const [y, mo, d] = baseYmd.split('-').map(Number);
    let target;
    if (rel[2] === 'd') {
      target = new Date(Date.UTC(y, mo - 1, d + n));
    } else {
      // Oy qo'shish: 31-yanvar + 1 oy → 28/29-fevral (oy oxiridan oshib ketmaydi).
      const first = new Date(Date.UTC(y, mo - 1 + n, 1));
      const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
      target = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, lastDay)));
    }
    return endOfTashkentDay(target.toISOString().slice(0, 10));
  }
  return endOfTashkentDay(s);
}

/** Dilerning holati (matn): faol / bloklangan / muddati o'tgan. */
export function accessState(row, now = new Date()) {
  if (row.status === 'BLOCKED') return 'BLOKLANGAN';
  if (row.paid_until && new Date(row.paid_until).getTime() < now.getTime()) return 'MUDDATI_OTGAN';
  if (!row.is_active) return 'OCHIRILGAN';
  return 'FAOL';
}

export function formatBytes(n) {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}

/** Date → `YYYY-MM-DD HH:MM` (Toshkent); yo'q bo'lsa `-`. */
export function formatDateTime(d) {
  if (!d) return '-';
  const t = new Date(new Date(d).getTime() + TASHKENT_OFFSET_MS).toISOString();
  return `${t.slice(0, 10)} ${t.slice(11, 16)}`;
}

/** Papkadagi barcha fayllar hajmi (bayt) va soni, ichki papkalar bilan. Papka yo'q bo'lsa 0. */
export async function dirSize(dir) {
  let bytes = 0;
  let files = 0;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return { bytes: 0, files: 0 };
    throw err;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      const sub = await dirSize(p);
      bytes += sub.bytes;
      files += sub.files;
    } else if (e.isFile()) {
      bytes += (await stat(p)).size;
      files += 1;
    }
  }
  return { bytes, files };
}

/** Oddiy matn jadvali (ustunlar kengligi bo'yicha tekislangan). */
export function renderTable(headers, rows) {
  const all = [headers, ...rows].map((r) => r.map((c) => String(c ?? '')));
  const widths = headers.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd();
  return [line(all[0]), widths.map((w) => '-'.repeat(w)).join('  '), ...all.slice(1).map(line)].join('\n');
}

export const USAGE = `AvtoHisob — dilerlarni (avtosalonlarni) boshqarish (faqat serverda)

Ishlatilishi:  npm run dealers -- <buyruq> [parametrlar]

  create --phone +998901234567 --name "Salon nomi" [--pin 1234] [--paid-until 2027-01-31|+1m]
        Yangi diler va egasi akkaunti. --pin berilmasa tasodifiy PIN chiqariladi (bir marta ko'rsatiladi).
  list [--json]
        Hamma dilerlar: holat, obuna, mashina/sotuv soni, rasmlar hajmi, oxirgi kirish.
  show <telefon|id>
        Bitta diler haqida batafsil.
  block <telefon|id> [--reason "sabab"]
        Bloklash: kirish va barcha so'rovlar 403 DEALERSHIP_BLOCKED. Ma'lumot o'chmaydi.
  unblock <telefon|id>
        Blokdan chiqarish.
  paid-until <telefon|id> <YYYY-MM-DD | +30d | +3m | none>
        Obuna muddati (Toshkent vaqti bilan shu kun oxirigacha). none — cheklovsiz.
  reset-pin <telefon|id> [--pin 1234]
        PIN'ni tiklash: eski sessiyalar yopiladi, xato urinishlar bloki olinadi.

Sozlamalar .env dan: DATABASE_URL, UPLOAD_DIR.
`;
