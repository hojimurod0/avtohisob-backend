// Dilerlarni boshqarish: bazadagi amallar. `db` — pg.Client (yoki `query(sql, params)` ga ega istalgan obyekt).
// Har bir o'zgarish audit_log jadvaliga `ADMIN_CLI_*` amali bilan yoziladi.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import { CliError, dirSize } from './dealers-lib.mjs';

/** Ilova bilan bir xil bcrypt narxi. */
export const BCRYPT_ROUNDS = 10;

const DEALER_COLUMNS = `d.id, d.name, d.phone, d.is_active, d.status::text AS status, d.paid_until,
  d.blocked_at, d.blocked_reason, d.last_login_at, d.failed_attempts, d.locked_until, d.created_at`;

async function audit(db, dealershipId, action, payload = null) {
  await db.query(
    `INSERT INTO audit_log (id, dealership_id, action, entity, entity_id, payload)
     VALUES ($1, $2, $3, 'dealership', $2, $4)`,
    [randomUUID(), dealershipId, action, payload ? JSON.stringify(payload) : null],
  );
}

/** Dilerni ID yoki telefon bo'yicha topadi; yo'q bo'lsa CliError. */
export async function findDealer(db, ref) {
  const { rows } = ref.id
    ? await db.query(`SELECT ${DEALER_COLUMNS} FROM dealerships d WHERE d.id = $1`, [ref.id])
    : await db.query(`SELECT ${DEALER_COLUMNS} FROM dealerships d WHERE d.phone = $1`, [ref.phone]);
  if (!rows[0]) throw new CliError(`Diler topilmadi: ${ref.id || ref.phone}`);
  return rows[0];
}

/** Yangi diler + egasi akkaunti. */
export async function createDealer(db, { phone, name, pin, paidUntil = null }) {
  const exists = await db.query('SELECT id FROM dealerships WHERE phone = $1', [phone]);
  if (exists.rows[0]) throw new CliError(`Bu raqam allaqachon ro'yxatda: ${phone}`);
  const id = randomUUID();
  const hash = await bcrypt.hash(pin, BCRYPT_ROUNDS);
  await db.query('BEGIN');
  try {
    await db.query(
      `INSERT INTO dealerships (id, name, phone, password_hash, role, is_active, status, paid_until, updated_at)
       VALUES ($1, $2, $3, $4, 'OWNER', true, 'ACTIVE', $5, now())`,
      [id, name, phone, hash, paidUntil],
    );
    await audit(db, id, 'ADMIN_CLI_CREATE', { phone, name, paid_until: paidUntil });
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    if (err && err.code === '23505') throw new CliError(`Bu raqam allaqachon ro'yxatda: ${phone}`);
    throw err;
  }
  return findDealer(db, { id });
}

/** Hamma dilerlar va ularning hajmi (rasmlar papkasi `<uploadDir>/<id>/`). */
export async function listDealers(db, uploadDir) {
  const { rows } = await db.query(
    `SELECT ${DEALER_COLUMNS},
       (SELECT count(*) FROM cars c WHERE c.dealership_id = d.id AND c.deleted_at IS NULL)::int AS cars,
       (SELECT count(*) FROM sales s WHERE s.dealership_id = d.id AND s.status <> 'CANCELLED')::int AS sales,
       (SELECT max(r.created_at) FROM refresh_tokens r WHERE r.dealership_id = d.id) AS last_activity
     FROM dealerships d
     ORDER BY d.created_at`,
  );
  for (const row of rows) {
    const size = await dirSize(join(uploadDir, row.id));
    row.upload_bytes = size.bytes;
    row.upload_files = size.files;
  }
  return rows;
}

export async function setBlocked(db, dealer, blocked, reason = null) {
  await db.query(
    blocked
      ? `UPDATE dealerships SET status = 'BLOCKED', blocked_at = now(), blocked_reason = $2, updated_at = now() WHERE id = $1`
      : `UPDATE dealerships SET status = 'ACTIVE', blocked_at = NULL, blocked_reason = NULL, updated_at = now() WHERE id = $1`,
    blocked ? [dealer.id, reason] : [dealer.id],
  );
  await audit(db, dealer.id, blocked ? 'ADMIN_CLI_BLOCK' : 'ADMIN_CLI_UNBLOCK', reason ? { reason } : null);
  return findDealer(db, { id: dealer.id });
}

export async function setPaidUntil(db, dealer, paidUntil) {
  await db.query('UPDATE dealerships SET paid_until = $2, updated_at = now() WHERE id = $1', [
    dealer.id,
    paidUntil,
  ]);
  await audit(db, dealer.id, 'ADMIN_CLI_PAID_UNTIL', {
    from: dealer.paid_until,
    to: paidUntil,
  });
  return findDealer(db, { id: dealer.id });
}

/**
 * PIN'ni tiklash. Parol versiyasi (`password_changed_at`) yangilanadi — barcha eski access tokenlar
 * keyingi so'rovda 401 SESSION_REVOKED oladi; refresh tokenlar bekor qilinadi; xato urinishlar bloki olinadi.
 */
export async function resetPin(db, dealer, pin, now = new Date()) {
  const hash = await bcrypt.hash(pin, BCRYPT_ROUNDS);
  await db.query('BEGIN');
  try {
    await db.query(
      `UPDATE dealerships SET password_hash = $2, password_changed_at = $3, failed_attempts = 0,
              locked_until = NULL, updated_at = now() WHERE id = $1`,
      [dealer.id, hash, now],
    );
    await db.query(
      'UPDATE refresh_tokens SET revoked_at = $2 WHERE dealership_id = $1 AND revoked_at IS NULL',
      [dealer.id, now],
    );
    await audit(db, dealer.id, 'ADMIN_CLI_RESET_PIN');
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }
}
