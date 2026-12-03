// Buyruqlarni bajaradi: `runCli(argv, { db, uploadDir, print })`. Baza ulanishi tashqaridan beriladi (testlar uchun).
import {
  CliError,
  USAGE,
  accessState,
  formatBytes,
  formatDateTime,
  generatePin,
  normalizePhone,
  parseArgs,
  parseDealerRef,
  renderTable,
  resolvePaidUntil,
  tashkentYmd,
  validateName,
  validatePin,
} from './dealers-lib.mjs';
import {
  createDealer,
  findDealer,
  listDealers,
  resetPin,
  setBlocked,
  setPaidUntil,
} from './dealers-db.mjs';

const paidText = (d) => (d ? tashkentYmd(new Date(d)) : 'cheksiz');

function describe(d, now) {
  return [
    `ID:            ${d.id}`,
    `Salon:         ${d.name}`,
    `Telefon:       ${d.phone}`,
    `Holat:         ${accessState(d, now)}${d.blocked_reason ? ` (sabab: ${d.blocked_reason})` : ''}`,
    `Obuna:         ${paidText(d.paid_until)}`,
    `Oxirgi kirish: ${formatDateTime(d.last_login_at)}`,
    `Yaratilgan:    ${formatDateTime(d.created_at)}`,
    ...(d.locked_until && new Date(d.locked_until) > now
      ? [`PIN bloki:     ${formatDateTime(d.locked_until)} gacha (xato urinishlar)`]
      : []),
  ].join('\n');
}

/** PIN: `--pin` yoki DEALER_PIN muhit o'zgaruvchisi; ikkalasi ham yo'q bo'lsa tasodifiy. */
function pinFrom(args, env) {
  const given = args.pin !== undefined && args.pin !== true ? args.pin : env.DEALER_PIN;
  return given ? { pin: validatePin(given), generated: false } : { pin: generatePin(), generated: true };
}

export async function runCli(argv, { db, uploadDir, print = console.log, env = process.env, now = new Date() }) {
  const args = parseArgs(argv);
  const [cmd, ref, value] = args._;

  switch (cmd) {
    case 'create': {
      const phone = normalizePhone(args.phone);
      const name = validateName(args.name);
      const { pin, generated } = pinFrom(args, env);
      const paidUntil = args['paid-until'] ? resolvePaidUntil(args['paid-until'], null, now) : null;
      const d = await createDealer(db, { phone, name, pin, paidUntil });
      print(`Diler yaratildi.\n${describe(d, now)}`);
      if (generated) print(`PIN: ${pin}   (faqat hozir ko'rsatiladi — egasiga xavfsiz yo'l bilan bering)`);
      return d;
    }

    case 'list': {
      const rows = await listDealers(db, uploadDir);
      if (args.json) {
        print(JSON.stringify(rows, null, 2));
        return rows;
      }
      if (rows.length === 0) {
        print("Dilerlar yo'q.");
        return rows;
      }
      print(
        renderTable(
          ['Telefon', 'Salon', 'Holat', 'Obuna', 'Mashina', 'Sotuv', 'Rasmlar', 'Oxirgi kirish', 'ID'],
          rows.map((d) => [
            d.phone,
            d.name.length > 28 ? `${d.name.slice(0, 27)}…` : d.name,
            accessState(d, now),
            paidText(d.paid_until),
            d.cars,
            d.sales,
            `${formatBytes(d.upload_bytes)} (${d.upload_files})`,
            formatDateTime(d.last_login_at),
            d.id,
          ]),
        ),
      );
      const total = rows.reduce((s, d) => s + d.upload_bytes, 0);
      print(`\nJami: ${rows.length} diler, rasmlar ${formatBytes(total)}`);
      return rows;
    }

    case 'show': {
      const d = await findDealer(db, parseDealerRef(ref));
      print(describe(d, now));
      return d;
    }

    case 'block': {
      const d = await findDealer(db, parseDealerRef(ref));
      const reason = typeof args.reason === 'string' ? args.reason.trim().slice(0, 200) : null;
      const updated = await setBlocked(db, d, true, reason || null);
      print(`Bloklandi: ${d.name} (${d.phone}). Ma'lumotlari saqlanadi; kirishda 403 DEALERSHIP_BLOCKED.`);
      return updated;
    }

    case 'unblock': {
      const d = await findDealer(db, parseDealerRef(ref));
      const updated = await setBlocked(db, d, false);
      print(`Blokdan chiqarildi: ${d.name} (${d.phone}). Holat: ${accessState(updated, now)}`);
      return updated;
    }

    case 'paid-until': {
      const d = await findDealer(db, parseDealerRef(ref));
      if (value === undefined) throw new CliError('Muddat ko\'rsatilmagan: YYYY-MM-DD, +30d, +3m yoki none');
      const paidUntil = resolvePaidUntil(value, d.paid_until ? new Date(d.paid_until) : null, now);
      const updated = await setPaidUntil(db, d, paidUntil);
      print(`Obuna: ${d.name} (${d.phone}) — ${paidText(d.paid_until)} → ${paidText(paidUntil)}. Holat: ${accessState(updated, now)}`);
      return updated;
    }

    case 'reset-pin': {
      const d = await findDealer(db, parseDealerRef(ref));
      const { pin, generated } = pinFrom(args, env);
      await resetPin(db, d, pin, now);
      print(`PIN tiklandi: ${d.name} (${d.phone}). Barcha qurilmalarda qayta kirish kerak bo'ladi.`);
      if (generated) print(`Yangi PIN: ${pin}   (faqat hozir ko'rsatiladi)`);
      return d;
    }

    case undefined:
    case 'help':
    case '--help':
      print(USAGE);
      return null;

    default:
      throw new CliError(`Noma'lum buyruq: ${cmd}\n\n${USAGE}`);
  }
}
