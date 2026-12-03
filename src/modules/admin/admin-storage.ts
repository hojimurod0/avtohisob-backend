import { readdir, stat, statfs } from 'fs/promises';
import { join } from 'path';
import { privateUploadDir } from '../../common/helpers/upload-paths.helper.js';

/** Papkadagi fayllar hajmi (bayt), ichki papkalar bilan. Papka yo'q bo'lsa 0. */
export async function dirSize(dir: string): Promise<number> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return 0;
    throw err;
  }
  let bytes = 0;
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) bytes += await dirSize(p);
    else if (e.isFile()) bytes += (await stat(p)).size;
  }
  return bytes;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { bytes: number; at: number }>();

/**
 * Diler rasmlari (`<UPLOAD_DIR>/<dealershipId>/`) hajmi. Admin ro'yxati har ochilganda diskni qayta
 * aylanib chiqmasligi uchun 5 daqiqa xotirada saqlanadi. `id` berilmasa — butun UPLOAD_DIR.
 */
export async function uploadBytes(dealershipId?: string, now = Date.now()) {
  const key = dealershipId ?? '*';
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.bytes;
  const base = privateUploadDir();
  const bytes = await dirSize(dealershipId ? join(base, dealershipId) : base).catch(() => 0);
  if (cache.size > 5000) cache.clear();
  cache.set(key, { bytes, at: now });
  return bytes;
}

/** UPLOAD_DIR joylashgan diskdagi bo'sh joy (bayt); aniqlab bo'lmasa null. */
export async function diskFreeBytes(): Promise<number | null> {
  for (const dir of [privateUploadDir(), process.cwd()]) {
    try {
      const s = await statfs(dir);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      /* papka hali yaratilmagan — keyingisi */
    }
  }
  return null;
}
