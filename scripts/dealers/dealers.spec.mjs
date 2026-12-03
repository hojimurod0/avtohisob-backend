import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import {
  CliError,
  accessState,
  dirSize,
  endOfTashkentDay,
  formatBytes,
  generatePin,
  normalizePhone,
  parseArgs,
  parseDealerRef,
  resolvePaidUntil,
  tashkentYmd,
  validatePin,
} from './dealers-lib.mjs';
import { runCli } from './dealers-cli.mjs';

const ID = '11111111-2222-4333-8444-555555555555';
const NOW = new Date('2026-12-01T07:00:00Z'); // Toshkent: 12:00

/** Bazaga o'xshash soxta obyekt: bitta diler qatori, barcha so'rovlar yoziladi. */
function fakeDb(row = {}) {
  const dealer = {
    id: ID,
    name: 'Salon A',
    phone: '+998901112233',
    is_active: true,
    status: 'ACTIVE',
    paid_until: null,
    blocked_reason: null,
    last_login_at: null,
    created_at: NOW,
    ...row,
  };
  const calls = [];
  return {
    dealer,
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (/^SELECT .* FROM dealerships d WHERE d\.(id|phone)/s.test(sql)) {
        const key = /WHERE d\.id/.test(sql) ? 'id' : 'phone';
        return { rows: dealer[key] === params[0] ? [{ ...dealer }] : [] };
      }
      if (sql.startsWith('SELECT id FROM dealerships WHERE phone')) {
        return { rows: dealer.phone === params[0] ? [{ id: dealer.id }] : [] };
      }
      if (sql.startsWith('INSERT INTO dealerships')) {
        Object.assign(dealer, { id: params[0], name: params[1], phone: params[2], hash: params[3], paid_until: params[4] });
      }
      if (/SET status = 'BLOCKED'/.test(sql)) Object.assign(dealer, { status: 'BLOCKED', blocked_reason: params[1] });
      if (/SET status = 'ACTIVE'/.test(sql)) Object.assign(dealer, { status: 'ACTIVE', blocked_reason: null });
      if (/SET paid_until/.test(sql)) dealer.paid_until = params[1];
      if (/SET password_hash/.test(sql)) Object.assign(dealer, { hash: params[1], password_changed_at: params[2] });
      return { rows: [] };
    },
  };
}

const run = (argv, db, extra = {}) => {
  const out = [];
  return runCli(argv, { db, uploadDir: 'unused', print: (s) => out.push(s), now: NOW, env: {}, ...extra }).then(
    (r) => ({ r, out: out.join('\n') }),
  );
};

describe('dealers CLI — yordamchilar', () => {
  it('argumentlarni ajratadi', () => {
    expect(parseArgs(['create', '--phone', '+998901112233', '--name=Salon A', '--json'])).toEqual({
      _: ['create'],
      phone: '+998901112233',
      name: 'Salon A',
      json: true,
    });
  });

  it('telefon raqamini normallashtiradi va noto\'g\'risini rad etadi', () => {
    expect(normalizePhone('+998 90 111 22 33')).toBe('+998901112233');
    expect(normalizePhone('901112233')).toBe('+998901112233');
    expect(() => normalizePhone('+7 999 111 22 33')).toThrow(CliError);
    expect(() => normalizePhone(undefined)).toThrow(CliError);
  });

  it('PIN: aynan 4 raqam; tasodifiy PIN ham 4 raqam', () => {
    expect(validatePin('0042')).toBe('0042');
    expect(() => validatePin('123')).toThrow(CliError);
    expect(() => validatePin('12a4')).toThrow(CliError);
    for (let i = 0; i < 50; i++) expect(generatePin()).toMatch(/^\d{4}$/);
  });

  it('diler identifikatori: UUID yoki telefon', () => {
    expect(parseDealerRef(ID.toUpperCase())).toEqual({ id: ID });
    expect(parseDealerRef('998901112233')).toEqual({ phone: '+998901112233' });
    expect(() => parseDealerRef(undefined)).toThrow(CliError);
  });

  it('obuna muddati: kun Toshkent bo\'yicha oxirigacha amal qiladi', () => {
    const d = endOfTashkentDay('2027-01-31');
    expect(d.toISOString()).toBe('2027-01-31T18:59:59.999Z');
    expect(tashkentYmd(d)).toBe('2027-01-31');
    expect(() => endOfTashkentDay('2027-02-30')).toThrow(CliError);
    expect(() => endOfTashkentDay('31.01.2027')).toThrow(CliError);
  });

  it('obuna: +30d / +1m hozirgi muddatdan, o\'tib ketgan bo\'lsa bugundan uzaytiradi; none — cheksiz', () => {
    expect(tashkentYmd(resolvePaidUntil('+30d', null, NOW))).toBe('2026-12-31');
    const future = endOfTashkentDay('2027-01-31');
    expect(tashkentYmd(resolvePaidUntil('+1m', future, NOW))).toBe('2027-02-28');
    const past = endOfTashkentDay('2026-10-01');
    expect(tashkentYmd(resolvePaidUntil('+1m', past, NOW))).toBe('2027-01-01');
    expect(resolvePaidUntil('none', future, NOW)).toBeNull();
    expect(() => resolvePaidUntil('+0d', null, NOW)).toThrow(CliError);
  });

  it('holat: blok muddatdan ustun', () => {
    const expired = new Date('2026-11-30T00:00:00Z');
    expect(accessState({ status: 'ACTIVE', is_active: true, paid_until: null }, NOW)).toBe('FAOL');
    expect(accessState({ status: 'ACTIVE', is_active: true, paid_until: expired }, NOW)).toBe('MUDDATI_OTGAN');
    expect(accessState({ status: 'BLOCKED', is_active: true, paid_until: expired }, NOW)).toBe('BLOKLANGAN');
  });

  it('papka hajmi ichki papkalar bilan hisoblanadi; papka yo\'q bo\'lsa 0', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dealers-size-'));
    try {
      mkdirSync(join(dir, 'a', 'b'), { recursive: true });
      writeFileSync(join(dir, 'x.jpg'), Buffer.alloc(100));
      writeFileSync(join(dir, 'a', 'b', 'y.jpg'), Buffer.alloc(2048));
      expect(await dirSize(dir)).toEqual({ bytes: 2148, files: 2 });
      expect(await dirSize(join(dir, 'yoq'))).toEqual({ bytes: 0, files: 0 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(formatBytes(2148)).toBe('2.1 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('dealers CLI — buyruqlar', () => {
  it('create: bcrypt bilan PIN, PIN berilmasa tasodifiy chiqaradi, audit yoziladi', async () => {
    const db = fakeDb({ phone: '+998000000000' });
    const { out } = await run(['create', '--phone', '+998 90 777 66 55', '--name', 'Yangi Salon', '--paid-until', '2027-03-01'], db);
    expect(db.dealer.phone).toBe('+998907776655');
    expect(db.dealer.name).toBe('Yangi Salon');
    expect(tashkentYmd(db.dealer.paid_until)).toBe('2027-03-01');
    const pin = /PIN: (\d{4})/.exec(out)[1];
    expect(await bcrypt.compare(pin, db.dealer.hash)).toBe(true);
    expect(db.calls.some((c) => /INSERT INTO audit_log/.test(c.sql) && c.params[2] === 'ADMIN_CLI_CREATE')).toBe(true);
    expect(db.calls.map((c) => c.sql)).toContain('COMMIT');
  });

  it('create: band raqam — xato, hech narsa yozilmaydi', async () => {
    const db = fakeDb();
    await expect(run(['create', '--phone', '+998901112233', '--name', 'X Salon', '--pin', '1234'], db)).rejects.toThrow(
      /allaqachon/,
    );
    expect(db.calls.some((c) => /INSERT/.test(c.sql))).toBe(false);
  });

  it('block / unblock: holat va sabab, audit', async () => {
    const db = fakeDb();
    await run(['block', '+998901112233', '--reason', 'to\'lov yo\'q'], db);
    expect(db.dealer.status).toBe('BLOCKED');
    expect(db.dealer.blocked_reason).toBe("to'lov yo'q");
    await run(['unblock', ID], db);
    expect(db.dealer.status).toBe('ACTIVE');
    const actions = db.calls.filter((c) => /audit_log/.test(c.sql)).map((c) => c.params[2]);
    expect(actions).toEqual(['ADMIN_CLI_BLOCK', 'ADMIN_CLI_UNBLOCK']);
  });

  it('paid-until: aniq sana va uzaytirish', async () => {
    const db = fakeDb({ paid_until: endOfTashkentDay('2027-01-10') });
    await run(['paid-until', '+998901112233', '+30d'], db);
    expect(tashkentYmd(db.dealer.paid_until)).toBe('2027-02-09');
    await run(['paid-until', '+998901112233', 'none'], db);
    expect(db.dealer.paid_until).toBeNull();
    await expect(run(['paid-until', '+998901112233'], db)).rejects.toThrow(CliError);
  });

  it('reset-pin: yangi xesh, parol versiyasi, refresh tokenlar bekor, bloki olinadi', async () => {
    const db = fakeDb();
    await run(['reset-pin', '+998901112233', '--pin', '7391'], db);
    expect(await bcrypt.compare('7391', db.dealer.hash)).toBe(true);
    expect(db.dealer.password_changed_at).toEqual(NOW);
    const sqls = db.calls.map((c) => c.sql);
    expect(sqls.some((s) => /failed_attempts = 0/.test(s) && /locked_until\s*= NULL/.test(s))).toBe(true);
    expect(sqls.some((s) => /UPDATE refresh_tokens SET revoked_at/.test(s))).toBe(true);
  });

  it('PIN DEALER_PIN muhit o\'zgaruvchisidan ham olinadi (buyruq qatorida ko\'rinmasin)', async () => {
    const db = fakeDb();
    const { out } = await run(['reset-pin', ID], db, { env: { DEALER_PIN: '0007' } });
    expect(await bcrypt.compare('0007', db.dealer.hash)).toBe(true);
    expect(out).not.toMatch(/0007/);
  });

  it('topilmagan diler va noma\'lum buyruq — CliError', async () => {
    await expect(run(['block', '+998909999999'], fakeDb())).rejects.toThrow(/topilmadi/);
    await expect(run(['nimadir'], fakeDb())).rejects.toThrow(CliError);
  });
});
