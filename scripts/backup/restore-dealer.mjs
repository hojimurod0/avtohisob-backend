#!/usr/bin/env node
// AvtoHisob — BITTA dilerning ma'lumotlarini zaxiradan ishlab turgan bazaga qaytaradi (boshqa dilerlarga tegmaydi).
//
// 1) Zaxirani VAQTINCHALIK bo'sh bazaga to'liq tiklang (restore.sh), so'ng shu bazani migratsiya qiling:
//      createdb avto_hisob_restore_tmp
//      bash scripts/backup/restore.sh backup_KUN_OY_YIL.tar.gpg "postgresql://.../avto_hisob_restore_tmp"
// 2) Shu skript bilan bitta dilerni ko'chiring:
//      SOURCE_DATABASE_URL=postgresql://.../avto_hisob_restore_tmp \
//      DATABASE_URL=postgresql://.../avto_hisob_db \
//      node scripts/backup/restore-dealer.mjs <dealershipId> [--replace] [--dry-run]
//    --replace : dilerning hozirgi ma'lumotlari o'chirilib, zaxiradagisi yoziladi (aks holda diler bazada bo'lsa to'xtaydi).
//    --dry-run : faqat nechta qator ko'chishini ko'rsatadi, hech narsa yozmaydi.
// 3) Rasmlarni zaxiradagi uploads.tar dan qaytaring (restore.sh RESTORE_UPLOADS_TO bilan ochadi):
//      rsync -a --delete <ochilgan-uploads>/<dealershipId>/ "$UPLOAD_DIR/<dealershipId>/"
//
// Hammasi bitta tranzaksiyada: xato bo'lsa hech narsa o'zgarmaydi. Refresh tokenlar va qurilma tokenlari
// ko'chirilmaydi (egasi qayta kiradi, ilova qurilmani qayta ro'yxatdan o'tkazadi).
import 'dotenv/config';
import pg from 'pg';

/** FK tartibida: avval ota jadvallar. `where` — $1 = dealershipId. */
export const DEALER_TABLES = [
  { table: 'dealerships', where: 'id = $1' },
  { table: 'cars', where: 'dealership_id = $1' },
  { table: 'sales', where: 'dealership_id = $1' },
  { table: 'sale_schedules', where: 'sale_id IN (SELECT id FROM sales WHERE dealership_id = $1)' },
  { table: 'payments', where: 'dealership_id = $1' },
  { table: 'car_expenses', where: 'dealership_id = $1' },
  { table: 'car_photos', where: 'dealership_id = $1' },
  { table: 'overheads', where: 'dealership_id = $1' },
  { table: 'notifications', where: 'dealership_id = $1' },
  { table: 'audit_log', where: 'dealership_id = $1' },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const quote = (id) => `"${String(id).replace(/"/g, '""')}"`;

async function columnsOf(db, table) {
  const { rows } = await db.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  );
  return rows.map((r) => r.column_name);
}

/**
 * Manba bazadan dilerning qatorlarini o'qib, maqsad bazaga yozadi.
 * Qatorlar Postgres'ning o'zida JSON'ga aylantiriladi (sana/bigint aniqligi saqlanadi) va
 * `json_populate_recordset` bilan qaytariladi; faqat ikkala bazada bor ustunlar ko'chadi.
 */
export async function restoreDealer(source, target, dealershipId, { replace = false, dryRun = false, log = console.log } = {}) {
  if (!UUID_RE.test(dealershipId) && !/^[\w-]{1,64}$/.test(dealershipId)) {
    throw new Error(`Noto'g'ri dealershipId: ${dealershipId}`);
  }
  const src = await source.query('SELECT id, name, phone FROM dealerships WHERE id = $1', [dealershipId]);
  if (!src.rows[0]) throw new Error(`Zaxirada bunday diler yo'q: ${dealershipId}`);
  const { name, phone } = src.rows[0];

  const existing = await target.query('SELECT id FROM dealerships WHERE id = $1', [dealershipId]);
  const phoneOwner = await target.query('SELECT id FROM dealerships WHERE phone = $1 AND id <> $2', [phone, dealershipId]);
  if (phoneOwner.rows[0]) {
    throw new Error(`Maqsad bazada ${phone} raqami boshqa dilerda (${phoneOwner.rows[0].id}) — avval uni hal qiling`);
  }
  if (existing.rows[0] && !replace) {
    throw new Error(`Diler maqsad bazada bor (${name}, ${phone}). Ustiga yozish uchun --replace bering`);
  }

  const plan = [];
  for (const { table, where } of DEALER_TABLES) {
    const [srcCols, dstCols] = [await columnsOf(source, table), await columnsOf(target, table)];
    const cols = srcCols.filter((c) => dstCols.includes(c));
    const { rows } = await source.query(
      `SELECT count(*)::int AS n, coalesce(json_agg(t), '[]')::text AS data FROM ${quote(table)} t WHERE ${where}`,
      [dealershipId],
    );
    plan.push({ table, cols, n: rows[0].n, data: rows[0].data });
  }
  log(`Diler: ${name} (${phone}) ${dealershipId}`);
  for (const p of plan) log(`  ${p.table.padEnd(16)} ${p.n}`);
  if (dryRun) {
    log('--dry-run: hech narsa yozilmadi');
    return plan.map(({ table, n }) => ({ table, n }));
  }

  await target.query('BEGIN');
  try {
    if (existing.rows[0]) {
      // sales → cars RESTRICT: avval sotuvlar (to'lov va jadval kaskad), keyin diler (qolgani kaskad).
      await target.query('DELETE FROM sales WHERE dealership_id = $1', [dealershipId]);
      await target.query('DELETE FROM dealerships WHERE id = $1', [dealershipId]);
    }
    for (const p of plan) {
      if (p.n === 0) continue;
      const list = p.cols.map(quote).join(', ');
      await target.query(
        `INSERT INTO ${quote(p.table)} (${list})
         SELECT ${list} FROM json_populate_recordset(NULL::${quote(p.table)}, $1::json)`,
        [p.data],
      );
    }
    await target.query('COMMIT');
  } catch (err) {
    await target.query('ROLLBACK');
    throw err;
  }
  log('Tiklandi. Rasmlarni ham qaytaring: <uploads>/<dealershipId>/ → $UPLOAD_DIR/<dealershipId>/');
  return plan.map(({ table, n }) => ({ table, n }));
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  const args = process.argv.slice(2);
  const id = args.find((a) => !a.startsWith('--'));
  const sourceUrl = process.env.SOURCE_DATABASE_URL?.trim();
  const targetUrl = process.env.DATABASE_URL?.trim();
  if (!id || !sourceUrl || !targetUrl) {
    console.error('Foydalanish: SOURCE_DATABASE_URL=... DATABASE_URL=... node scripts/backup/restore-dealer.mjs <dealershipId> [--replace] [--dry-run]');
    process.exit(2);
  }
  if (sourceUrl === targetUrl) {
    console.error('XATO: SOURCE_DATABASE_URL va DATABASE_URL bir xil — zaxirani alohida vaqtinchalik bazaga tiklang');
    process.exit(2);
  }
  const source = new pg.Client({ connectionString: sourceUrl });
  const target = new pg.Client({ connectionString: targetUrl });
  try {
    await source.connect();
    await target.connect();
    await restoreDealer(source, target, id, { replace: args.includes('--replace'), dryRun: args.includes('--dry-run') });
  } catch (err) {
    console.error('XATO:', err.message);
    process.exitCode = 1;
  } finally {
    await source.end().catch(() => {});
    await target.end().catch(() => {});
  }
}
