/**
 * 4-sessiya (X-1, X-2, X-3): multi-tenancy, fayllar va moliyaviy race'lar — HAQIQIY server va PostgreSQL ustida.
 *
 * Ishga tushirish (alohida vaqtinchalik baza bilan ishlayotgan backend kerak, ALLOW_REGISTRATION=true,
 * THROTTLE_LIMIT katta):
 *   E2E_BASE_URL=http://127.0.0.1:4555/api/v1 npx vitest run --config vitest.e2e.config.ts test/security.e2e-spec.ts
 * E2E_BASE_URL berilmasa — o'tkazib yuboriladi (CI va oddiy `vitest run` ga ta'sir qilmaydi).
 *
 * Testlar black-box: main.ts dagi haqiqiy bootstrap (helmet, ValidationPipe, filtrlar) bilan ishlaydi.
 */
import { createHmac, randomUUID } from 'crypto';
import { beforeAll, describe, expect, it } from 'vitest';

const BASE = process.env.E2E_BASE_URL?.replace(/\/$/, '');

type Res = { status: number; body: any; data: any; text: string; headers: Headers };

async function api(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Res> {
  const r = await fetch(BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await r.text();
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: r.status, body, data: body?.data, text, headers: r.headers };
}

async function upload(path: string, token: string | undefined, bytes: Buffer, mime = 'image/jpeg'): Promise<Res> {
  const fd = new FormData();
  fd.append('photo', new Blob([new Uint8Array(bytes)], { type: mime }), 'x.jpg');
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: fd,
  });
  const text = await r.text();
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: r.status, body, data: body?.data, text, headers: r.headers };
}

async function getRaw(path: string, token?: string) {
  const r = await fetch(BASE + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, headers: r.headers, buf };
}

function ok(r: Res, what: string) {
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${r.text.slice(0, 300)}`);
  return r.data;
}

/** Toshkent bo'yicha bugungi sana (YYYY-MM-DD). */
const today = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
/**
 * 7 xonali yagona son: bitta ishga tushirish ichida hisoblagich tufayli HECH QACHON takrorlanmaydi, ishga tushirishlar
 * orasida esa tasodifiy boshlang'ich siljish (shu bazada qayta yurgizish ham to'qnashmaydi).
 * Avval `Date.now()` ning oxirgi 5 raqami + 0–99 tasodif edi: bir millisekundda chaqirilgan 12 ta parallel `phone()`
 * faqat 100 variantdan tanlardi (~50% to'qnashuv) → telefon takrorlanib 409 PHONE_ALREADY_EXISTS (CI'da beqaror test).
 */
const UNIQ_BASE = Math.floor(Math.random() * 10_000_000);
let uniqSeq = 0;
const uniq = () => String((UNIQ_BASE + uniqSeq++) % 10_000_000).padStart(7, '0');
const phone = () => '+99890' + uniq();

/** Haqiqiy JPEG sarlavhasi (magic bytes) + ixtiyoriy dum. */
const JPEG = (tail = '') => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]), Buffer.from(tail)]);

type Salon = { id: string; token: string; refresh: string; name: string; phone: string };

async function register(label: string): Promise<Salon> {
  const name = `X ${label} ${uniq()}`;
  const p = phone();
  const d = ok(
    await api('POST', '/auth/register', {
      body: { name: 'Egasi ' + label, phone: p, password: '1234', dealership_name: name },
    }),
    'register',
  );
  return { id: d.dealership_id, token: d.access_token, refresh: d.refresh_token, name, phone: p };
}

// Davlat raqami takrorlanmasin: vaqtdan olingan raqam bir salonda ketma-ket qo'shilganda to'qnashardi.
let plateSeq = 100;
async function newCar(s: Salon, plate = '01A' + String(plateSeq++) + 'AA') {
  return ok(await api('POST', '/cars', { token: s.token, body: { model: 'Cobalt', year: 2022, plate, price: 12000 } }), 'car');
}

async function newPlanSale(s: Salon, carId: string, price = 10000, down = 2000, months = 4) {
  return ok(
    await api('POST', '/sales', {
      token: s.token,
      body: { car_id: carId, buyer_name: 'Xaridor', type: 'plan', sale_date: today(), price, down_payment: down, months },
    }),
    'sale',
  );
}

async function pay(s: Salon, saleId: string, amount: number, key?: string) {
  return api('POST', `/sales/${saleId}/payments`, {
    token: s.token,
    body: { amount, date: today(), method: 'cash' },
    headers: key ? { 'Idempotency-Key': key } : {},
  });
}

async function saleState(s: Salon, saleId: string) {
  const sale = ok(await api('GET', `/sales/${saleId}`, { token: s.token }), 'sale get');
  const pays = ok(await api('GET', `/sales/${saleId}/payments`, { token: s.token }), 'payments get');
  const list: any[] = Array.isArray(pays) ? pays : (pays.data ?? pays.payments ?? pays.items);
  return { sale, payments: list };
}

describe.skipIf(!BASE)('X-1 · salonlararo izolyatsiya (A tokeni bilan B resurslari)', () => {
  let A: Salon;
  let B: Salon;
  let aStaffToken: string;
  const b: Record<string, string> = {};

  beforeAll(async () => {
    [A, B] = await Promise.all([register('A'), register('B')]);

    // B salonining to'liq to'plami: mashina (+xarajat, rasm, sotuvchi pasporti), nasiya sotuv
    // (+xaridor pasporti, to'lov, ochiq havola), bildirishnoma, xodim.
    const car = await newCar(B);
    b.car = car.id;
    b.expense = ok(await api('POST', `/cars/${b.car}/expenses`, { token: B.token, body: { date: today(), title: 'Yuvish', amount: 50 } }), 'exp').id;
    b.photo = ok(await upload(`/cars/${b.car}/photos`, B.token, JPEG()), 'photo').id;
    ok(await upload(`/cars/${b.car}/passport-photo`, B.token, JPEG()), 'car passport');
    const sale = await newPlanSale(B, b.car);
    b.sale = sale.id;
    ok(await upload(`/sales/${b.sale}/passport-photo`, B.token, JPEG()), 'sale passport');
    b.payment = ok(await pay(B, b.sale, 500), 'pay').payment.id;
    b.publicToken = ok(await api('POST', `/sales/${b.sale}/public-link`, { token: B.token }), 'link').token;
    const notifs = ok(await api('GET', '/notifications', { token: B.token }), 'notif');
    b.notification = notifs.data[0].id;
    b.staff = ok(await api('POST', '/staff', { token: B.token, body: { name: 'B xodim', phone: phone(), pin: '5678' } }), 'staff').id;
    // B ning ikkinchi (sotilmagan) mashinasi — A undan sotuv yarata olmasligi kerak.
    b.stockCar = (await newCar(B)).id;

    // A ning xodimi — staff tokeni bilan ham tekshiriladi.
    const sPhone = phone();
    ok(await api('POST', '/staff', { token: A.token, body: { name: 'A xodim', phone: sPhone, pin: '4321' } }), 'a staff');
    aStaffToken = ok(await api('POST', '/auth/login', { body: { phone: sPhone, password: '4321' } }), 'staff login').access_token;
  }, 60_000);

  /** [usul, yo'l, body?] — har biri A egasi va A xodimi tokeni bilan 404 qaytarishi kerak. */
  const attacks = (): [string, string, unknown?][] => [
    ['GET', `/cars/${b.car}`],
    ['PUT', `/cars/${b.car}`, { model: 'Hacked', year: 2022, plate: '01A000AA' }],
    ['DELETE', `/cars/${b.car}`],
    ['GET', `/cars/${b.car}/expenses`],
    ['POST', `/cars/${b.car}/expenses`, { date: today(), title: 'Hack', amount: 1 }],
    ['DELETE', `/expenses/${b.expense}`],
    ['GET', `/cars/${b.car}/photos`],
    ['GET', `/cars/${b.car}/photos/${b.photo}`],
    ['DELETE', `/cars/${b.car}/photos/${b.photo}`],
    ['GET', `/cars/${b.car}/passport-photo`],
    ['GET', `/cars/${b.car}/passport-photo-back`],
    ['GET', `/sales/${b.sale}`],
    ['GET', `/sales/${b.sale}/report-text`],
    ['PUT', `/sales/${b.sale}/passport`, { passport_number: 'AA1234567' }],
    ['GET', `/sales/${b.sale}/passport-photo`],
    ['GET', `/sales/${b.sale}/passport-photo-back`],
    ['POST', `/sales/${b.sale}/cancel`, { reason: 'hack test' }],
    ['GET', `/sales/${b.sale}/payments`],
    ['POST', `/sales/${b.sale}/payments/preview`, { amount: 100 }],
    ['POST', `/sales/${b.sale}/payments`, { amount: 100, date: today(), method: 'cash' }],
    ['POST', `/payments/${b.payment}/void`, { reason: 'hack test' }],
    ['GET', `/payments/${b.payment}/receipt`],
    ['POST', `/sales/${b.sale}/public-link`],
    ['DELETE', `/sales/${b.sale}/public-link`],
    ['POST', `/notifications/${b.notification}/read`],
    ['PATCH', `/staff/${b.staff}`, { is_active: false }],
    ['POST', `/staff/${b.staff}/reset-pin`, { pin: '0000' }],
    ['POST', '/sales', { car_id: b.stockCar, buyer_name: 'Hack', type: 'cash', sale_date: today(), price: 1 }],
  ];

  it('A egasi: B ning har bir resursi — 404 (yoki staff uchun 403), hech biri 2xx emas', async () => {
    const bad: string[] = [];
    for (const [m, p, body] of attacks()) {
      const r = await api(m, p, { token: A.token, body });
      if (r.status !== 404) bad.push(`${m} ${p} → ${r.status} ${r.text.slice(0, 120)}`);
    }
    expect(bad).toEqual([]);
  });

  it('A xodimi: B resurslari — 2xx yo‘q (404, owner-only yo‘llar 403)', async () => {
    const bad: string[] = [];
    for (const [m, p, body] of attacks()) {
      const r = await api(m, p, { token: aStaffToken, body });
      if (r.status !== 404 && r.status !== 403) bad.push(`${m} ${p} → ${r.status}`);
    }
    expect(bad).toEqual([]);
  });

  it('A ning ro‘yxat/hisobot javoblarida B ning hech bir id si yoki nomi yo‘q', async () => {
    const paths = [
      '/cars?limit=100',
      '/sales?limit=100',
      '/payments?limit=100',
      `/expenses?car_ids=${b.car},${b.stockCar}`,
      '/clients',
      '/debtors',
      '/notifications',
      '/notifications/unread-count',
      '/reports/cash',
      '/reports/today-payments',
      '/reports/month',
      '/reports/overdue',
      '/overheads',
      '/staff',
      '/settings',
      '/auth/me',
    ];
    const needles = [B.id, B.name, ...Object.values(b)];
    const leaks: string[] = [];
    for (const p of paths) {
      const r = await api('GET', p, { token: A.token });
      expect(r.status, p).toBeLessThan(300);
      for (const n of needles) if (r.text.includes(n)) leaks.push(`${p} ∋ ${n}`);
    }
    expect(leaks).toEqual([]);
  });

  it('body/query orqali dealership_id berish ta’sir qilmaydi', async () => {
    // ValidationPipe noma'lum maydonni rad etadi yoki e'tiborsiz qoldiradi — ikkala holatda ham B ga yozilmaydi.
    const r = await api('POST', '/cars', {
      token: A.token,
      body: { model: 'Inj', year: 2022, plate: '01A999ZZ', dealership_id: B.id, dealershipId: B.id },
    });
    expect([201, 400]).toContain(r.status);
    const bCars = ok(await api('GET', '/cars?limit=100', { token: B.token }), 'b cars');
    expect(JSON.stringify(bCars)).not.toContain('01A999ZZ');
    const q = await api('GET', `/cars?dealership_id=${B.id}&dealershipId=${B.id}`, { token: A.token });
    expect(q.text).not.toContain(b.car);
  });

  it('A logout qilib B ning refresh tokenini yubora olmaydi (B sessiyasi saqlanadi)', async () => {
    await api('POST', '/auth/logout', { token: A.token, body: { refresh_token: B.refresh } });
    const r = await api('POST', '/auth/refresh', { body: { refresh_token: B.refresh } });
    expect(r.status).toBe(200);
    B.refresh = r.data.refresh_token;
    B.token = r.data.access_token;
  });

  it('hujumlardan keyin B ma’lumoti o‘zgarmagan', async () => {
    const car = ok(await api('GET', `/cars/${b.car}`, { token: B.token }), 'car');
    expect(car.model).toBe('Cobalt');
    const { sale, payments } = await saleState(B, b.sale);
    expect(String(sale.status).toLowerCase()).toBe('active');
    expect(sale.passport_number ?? '').not.toBe('AA1234567');
    const inst = payments.filter((p) => p.kind === 'installment' || p.kind === 'INSTALLMENT');
    expect(inst).toHaveLength(1);
    expect(inst[0].is_voided ?? inst[0].isVoided).toBeFalsy();
    const photos = ok(await api('GET', `/cars/${b.car}/photos`, { token: B.token }), 'photos');
    expect(photos).toHaveLength(1);
    const exps = ok(await api('GET', `/cars/${b.car}/expenses`, { token: B.token }), 'exps');
    expect(JSON.stringify(exps)).toContain(b.expense);
    expect(JSON.stringify(exps)).not.toContain('Hack');
    const staff = ok(await api('GET', '/staff', { token: B.token }), 'staff');
    expect(JSON.stringify(staff)).toContain(b.staff);
    expect((Array.isArray(staff) ? staff : staff.data).find((s: any) => s.id === b.staff).is_active).toBe(true);
    const stock = ok(await api('GET', `/cars/${b.stockCar}`, { token: B.token }), 'stock');
    expect(String(stock.status).toLowerCase()).toBe('stock');
    // Ochiq havola ishlaydi, lekin pasport ma'lumoti chiqmaydi.
    const pub = await api('GET', `/public/sales/${b.publicToken}`);
    expect(pub.status).toBe(200);
    expect(pub.text).not.toMatch(/passport|pinfl/i);
  });
});

describe.skipIf(!BASE)('Auth regressiya (X-1 bilan birga)', () => {
  let S: Salon;
  beforeAll(async () => {
    S = await register('Auth');
  });

  it('soxta imzoli JWT — 401', async () => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = enc({ alg: 'HS256', typ: 'JWT' });
    const body = enc({ sub: S.id, role: 'owner', exp: Math.floor(Date.now() / 1000) + 3600 });
    const sig = createHmac('sha256', 'wrong-secret').update(`${head}.${body}`).digest('base64url');
    expect((await api('GET', '/auth/me', { token: `${head}.${body}.${sig}` })).status).toBe(401);
    // alg=none
    expect((await api('GET', '/auth/me', { token: `${enc({ alg: 'none', typ: 'JWT' })}.${body}.` })).status).toBe(401);
  });

  it('salon tokeni admin API ga o‘tmaydi', async () => {
    // Admin sozlanmagan muhitda /admin butunlay 404 (yashirin); sozlanganda diler tokeni — 401.
    const r = await api('GET', '/admin/dealerships', { token: S.token });
    expect(process.env.E2E_ADMIN_LOGIN ? [401] : [404]).toContain(r.status);
  });

  it.skipIf(!process.env.E2E_ADMIN_LOGIN)('admin tokeni salon API ga o‘tmaydi; admin JWT alohida', async () => {
    const lr = await api('POST', '/admin/auth/login', {
      body: { login: process.env.E2E_ADMIN_LOGIN, password: process.env.E2E_ADMIN_PASSWORD },
    });
    expect(lr.status).toBeLessThan(300);
    const adminToken: string = lr.data.access_token ?? lr.data.token;
    expect(adminToken).toBeTruthy();
    expect((await api('GET', '/admin/dealerships', { token: adminToken })).status).toBe(200);
    for (const p of ['/auth/me', '/cars', '/sales', '/reports/cash']) {
      expect((await api('GET', p, { token: adminToken })).status, p).toBe(401);
    }
    // noto'g'ri parol — 401, xabarda parol/xesh yo'q
    const bad = await api('POST', '/admin/auth/login', { body: { login: process.env.E2E_ADMIN_LOGIN, password: 'notright123' } });
    expect(bad.status).toBe(401);
    expect(bad.text).not.toMatch(/\$2[aby]\$/);
  });

  it('refresh rotatsiyasi: eski refresh qayta ishlamaydi; logout dan keyin yangisi ham', async () => {
    const r1 = await api('POST', '/auth/refresh', { body: { refresh_token: S.refresh } });
    expect(r1.status).toBe(200);
    expect((await api('POST', '/auth/refresh', { body: { refresh_token: S.refresh } })).status).toBe(401);
    const fresh = r1.data.refresh_token;
    expect((await api('POST', '/auth/logout', { token: r1.data.access_token, body: { refresh_token: fresh } })).status).toBe(200);
    expect((await api('POST', '/auth/refresh', { body: { refresh_token: fresh } })).status).toBe(401);
  });

  it('bloklangan xodimning access tokeni darhol rad etiladi', async () => {
    const sPhone = phone();
    const st = ok(await api('POST', '/staff', { token: S.token, body: { name: 'Blok', phone: sPhone, pin: '2468' } }), 'staff');
    const t = ok(await api('POST', '/auth/login', { body: { phone: sPhone, password: '2468' } }), 'login').access_token;
    expect((await api('GET', '/cars', { token: t })).status).toBe(200);
    ok(await api('PATCH', `/staff/${st.id}`, { token: S.token, body: { is_active: false } }), 'block');
    expect([401, 403]).toContain((await api('GET', '/cars', { token: t })).status);
  });
});

describe.skipIf(!BASE)('X-2 · fayllar: tur, hajm, nosniff, ruxsat', () => {
  let A: Salon;
  let B: Salon;
  let carId: string;

  beforeAll(async () => {
    [A, B] = await Promise.all([register('FA'), register('FB')]);
    carId = (await newCar(A)).id;
  });

  it('rasm emas (HTML, image/jpeg deb yuborilgan) — 422', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    const r1 = await upload(`/cars/${carId}/passport-photo`, A.token, html, 'image/jpeg');
    expect(r1.status).toBe(422);
    const r2 = await upload(`/cars/${carId}/photos`, A.token, html, 'image/png');
    expect(r2.status).toBe(422);
    // SVG (XSS tashuvchisi) ham rasm sifatida qabul qilinmaydi
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await upload(`/cars/${carId}/photos`, A.token, svg, 'image/svg+xml')).status).toBe(422);
  });

  it('8 MB dan katta — rad etiladi (413/422), saqlanmaydi', async () => {
    const big = Buffer.concat([JPEG(), Buffer.alloc(8 * 1024 * 1024 + 10)]);
    const r = await upload(`/cars/${carId}/passport-photo`, A.token, big);
    expect([413, 422]).toContain(r.status);
    expect((await getRaw(`/cars/${carId}/passport-photo`, A.token)).status).toBe(404);
  });

  it('polyglot (JPEG sarlavha + HTML): image/jpeg + nosniff + CSP sandbox + private kesh bilan beriladi', async () => {
    const poly = JPEG('<html><script>alert(document.cookie)</script></html>');
    expect((await upload(`/cars/${carId}/passport-photo`, A.token, poly)).status).toBeLessThan(300);
    const g = await getRaw(`/cars/${carId}/passport-photo`, A.token);
    expect(g.status).toBe(200);
    expect(g.headers.get('content-type')).toMatch(/^image\/jpeg/);
    expect(g.headers.get('x-content-type-options')).toBe('nosniff');
    expect(g.headers.get('content-security-policy')).toMatch(/default-src 'none'.*sandbox/);
    expect(g.headers.get('cache-control')).toMatch(/private/);

    const ph = ok(await upload(`/cars/${carId}/photos`, A.token, poly), 'photo');
    const g2 = await getRaw(`/cars/${carId}/photos/${ph.id}`, A.token);
    expect(g2.status).toBe(200);
    expect(g2.headers.get('x-content-type-options')).toBe('nosniff');
    expect(g2.headers.get('content-security-policy')).toMatch(/sandbox/);
  });

  it('tokensiz va boshqa salon tokeni bilan rasm berilmaydi; /uploads/ dan to‘g‘ridan-to‘g‘ri ham', async () => {
    expect((await getRaw(`/cars/${carId}/passport-photo`)).status).toBe(401);
    expect((await getRaw(`/cars/${carId}/passport-photo`, B.token)).status).toBe(404);
    const origin = new URL(BASE!).origin;
    for (const ext of ['jpg', 'png', 'webp']) {
      const r = await fetch(`${origin}/uploads/${A.id}/${carId}.${ext}`);
      expect(r.status, ext).toBe(404);
    }
  });

  it('path traversal photoId/yo‘l bilan — 404/400, fayl chiqmaydi', async () => {
    for (const evil of ['..%2F..%2F.env', '..%5C..%5C.env', '%2e%2e%2fpackage.json', randomUUID()]) {
      const r = await getRaw(`/cars/${carId}/photos/${evil}`, A.token);
      expect([400, 404]).toContain(r.status);
      expect(r.buf.toString()).not.toMatch(/DATABASE_URL|"dependencies"/);
    }
  });

  it('X-2(b): bir vaqtda 12 ta rasm — limit (8) oshmaydi, pozitsiyalar takrorlanmaydi', async () => {
    const car = await newCar(A);
    const rs = await Promise.all(Array.from({ length: 12 }, () => upload(`/cars/${car.id}/photos`, A.token, JPEG())));
    const okCount = rs.filter((r) => r.status === 201).length;
    expect(okCount).toBe(8);
    expect(rs.filter((r) => r.status !== 201).every((r) => r.status === 422)).toBe(true);
    const list = ok(await api('GET', `/cars/${car.id}/photos`, { token: A.token }), 'list');
    expect(list).toHaveLength(8);
    expect(new Set(list.map((p: any) => p.position)).size).toBe(8);
  });
});

describe.skipIf(!BASE)('X-3 · moliya race (parallel so‘rovlar, haqiqiy PostgreSQL)', () => {
  let S: Salon;
  beforeAll(async () => {
    S = await register('Race');
  });

  const activeInst = (ps: any[]) => ps.filter((p) => String(p.kind).toLowerCase() === 'installment' && !(p.is_voided ?? p.isVoided));

  it('bir xil Idempotency-Key bilan 10 parallel to‘lov — bitta to‘lov, hammasi bir xil id', async () => {
    const sale = await newPlanSale(S, (await newCar(S)).id);
    const key = randomUUID();
    const rs = await Promise.all(Array.from({ length: 10 }, () => pay(S, sale.id, 300, key)));
    expect(rs.map((r) => r.status).every((s) => s === 201)).toBe(true);
    const ids = new Set(rs.map((r) => r.data.payment.id));
    expect(ids.size).toBe(1);
    const { payments } = await saleState(S, sale.id);
    expect(activeInst(payments)).toHaveLength(1);
  });

  it('kalitsiz parallel to‘lovlar qoldiqdan oshmaydi (qoldiq 8 000, 6 × 3 000 → faqat 2 tasi)', async () => {
    const sale = await newPlanSale(S, (await newCar(S)).id); // 10 000 − 2 000 = 8 000
    const rs = await Promise.all(Array.from({ length: 6 }, () => pay(S, sale.id, 3000)));
    const st = rs.map((r) => r.status).sort();
    expect(st.filter((s) => s === 201)).toHaveLength(2);
    expect(rs.filter((r) => r.status !== 201).every((r) => r.status === 422 && r.text.includes('AMOUNT_EXCEEDS_REMAINING'))).toBe(true);
    const { sale: after, payments } = await saleState(S, sale.id);
    expect(activeInst(payments).reduce((s, p) => s + Number(p.amount), 0)).toBe(6000);
    expect(String(after.status).toLowerCase()).toBe('active');
  });

  it('qoldiqni to‘liq yopuvchi parallel to‘lovlar: ortiqcha to‘lov yo‘q, shartnoma bir marta CLOSED', async () => {
    const sale = await newPlanSale(S, (await newCar(S)).id); // 8 000 qoldiq
    const rs = await Promise.all(Array.from({ length: 10 }, () => pay(S, sale.id, 2000)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(4);
    // oxirgi muvaffaqiyatli to'lovdan keyin keladiganlar: qoldiq 0 → 422 yoki CLOSED → 409
    expect(rs.filter((r) => r.status !== 201).every((r) => r.status === 422 || r.status === 409)).toBe(true);
    const { sale: after, payments } = await saleState(S, sale.id);
    expect(activeInst(payments).reduce((s, p) => s + Number(p.amount), 0)).toBe(8000);
    expect(String(after.status).toLowerCase()).toBe('closed');
  });

  it('parallel to‘lovlarda kvitansiya raqamlari takrorlanmaydi (bir nechta sotuv bo‘ylab)', async () => {
    const sales = await Promise.all([1, 2, 3].map(async () => newPlanSale(S, (await newCar(S)).id)));
    const rs = await Promise.all(sales.flatMap((s) => [pay(S, s.id, 100), pay(S, s.id, 100), pay(S, s.id, 100)]));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    const nums = rs.map((r) => r.data.payment.receipt_number);
    expect(new Set(nums).size).toBe(nums.length);
  });

  it('bitta to‘lovni 5 marta parallel void — bittasi 200, qolganlari 409; qoldiq to‘g‘ri tiklanadi', async () => {
    const sale = await newPlanSale(S, (await newCar(S)).id);
    const p = ok(await pay(S, sale.id, 8000), 'pay full'); // CLOSED
    const rs = await Promise.all(Array.from({ length: 5 }, () => api('POST', `/payments/${p.payment.id}/void`, { token: S.token, body: { reason: 'xato kiritildi' } })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.status !== 200).every((r) => r.status === 409)).toBe(true);
    const { sale: after, payments } = await saleState(S, sale.id);
    expect(activeInst(payments)).toHaveLength(0);
    expect(String(after.status).toLowerCase()).toBe('active'); // qarz qaytdi → qayta ochildi
  });

  it('void + yangi to‘lov parallel: yakuniy holat izchil (qoldiq ≥ 0, status qoldiqqa mos)', async () => {
    const sale = await newPlanSale(S, (await newCar(S)).id);
    const p1 = ok(await pay(S, sale.id, 5000), 'p1');
    const rs = await Promise.all([
      api('POST', `/payments/${p1.payment.id}/void`, { token: S.token, body: { reason: 'qayta' } }),
      pay(S, sale.id, 3000),
      pay(S, sale.id, 3000),
    ]);
    expect(rs[0].status).toBe(200);
    const { sale: after, payments } = await saleState(S, sale.id);
    const paid = activeInst(payments).reduce((s, p) => s + Number(p.amount), 0);
    expect(paid).toBeLessThanOrEqual(8000);
    expect(String(after.status).toLowerCase()).toBe(paid === 8000 ? 'closed' : 'active');
  });

  it('sotuvni bekor qilish + parallel to‘lovlar: bekor qilingandan keyin faol to‘lov qolmaydi, mashina omborda', async () => {
    const car = await newCar(S);
    const sale = await newPlanSale(S, car.id);
    const rs = await Promise.all([
      pay(S, sale.id, 1000),
      api('POST', `/sales/${sale.id}/cancel`, { token: S.token, body: { reason: 'mijoz qaytardi' } }),
      pay(S, sale.id, 1000),
      api('POST', `/sales/${sale.id}/cancel`, { token: S.token, body: { reason: 'mijoz qaytardi' } }),
      pay(S, sale.id, 1000),
    ]);
    const cancels = [rs[1], rs[3]];
    expect(cancels.filter((r) => r.status === 200)).toHaveLength(1);
    expect(cancels.filter((r) => r.status !== 200).every((r) => r.status === 409)).toBe(true);
    for (const r of [rs[0], rs[2], rs[4]]) expect([201, 409]).toContain(r.status);
    const { sale: after, payments } = await saleState(S, sale.id);
    expect(String(after.status).toLowerCase()).toBe('cancelled');
    // M-1: to'lovlar void qilinmaydi (tarix saqlanadi); qaytarish sotuvda yoziladi.
    expect(after.cancel?.refund_amount).toBe(
      payments
        .filter((p) => !(p.is_voided ?? p.isVoided))
        .reduce((a, p) => a + Number(p.contract_amount ?? p.amount), 0),
    );
    const c = ok(await api('GET', `/cars/${car.id}`, { token: S.token }), 'car');
    expect(String(c.status).toLowerCase()).toBe('stock');
    // bekor qilingan sotuvga keyin to'lov ham, void ham o'tmaydi
    expect((await pay(S, sale.id, 100)).status).toBe(409);
  });

  it('bitta mashinani 5 ta parallel sotish — faqat bitta sotuv', async () => {
    const car = await newCar(S);
    const rs = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        api('POST', '/sales', { token: S.token, body: { car_id: car.id, buyer_name: `X${i}`, type: 'cash', sale_date: today(), price: 9000 } }),
      ),
    );
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status !== 201).every((r) => r.status === 409)).toBe(true);
    const sales = ok(await api('GET', '/sales?limit=100', { token: S.token }), 'sales');
    const list: any[] = Array.isArray(sales) ? sales : sales.data;
    expect(list.filter((s) => s.car_id === car.id)).toHaveLength(1);
  });
});

/**
 * 5-sessiya (S-1…S-9, A-1) + 2026-12-03: xodim qo'shish cheklanmagan, egasi tahrirlaydi/o'chiradi; xodim individual tannarx/foydani
 * ko'radi (umumiy hisobotlar yopiq), mashina kartasida kim olgan / kim sotgan, admin obuna oyi va narxi.
 */
describe.skipIf(!BASE)('S · xodimlar v3: cheklovsiz qo‘shish, o‘chirish, individual foyda, olgan/sotgan', () => {
  let S: Salon;

  const addStaff = (s: Salon, name: string, p = phone(), pin = '1357') =>
    api('POST', '/staff', { token: s.token, body: { name, phone: p, pin } });
  const activeCount = async (s: Salon) =>
    (ok(await api('GET', '/staff', { token: s.token }), 'staff list') as any[]).filter((x) => x.is_active).length;

  beforeAll(async () => {
    S = await register('S');
  }, 30_000);

  it('qo‘shish cheklanmagan: 12 ta parallel qo‘shish (10 faol bor) → hammasi 201; blokdan chiqarish ham o‘tadi', async () => {
    for (let i = 1; i <= 10; i++) ok(await addStaff(S, `Faol ${i}`), `faol ${i}`);
    const blocked = ok(await addStaff(S, 'Bloklangan'), 'c');
    ok(await api('PATCH', `/staff/${blocked.id}`, { token: S.token, body: { is_active: false } }), 'block');

    const phones = Array.from({ length: 12 }, () => phone());
    expect(new Set(phones).size).toBe(12);
    const rs = await Promise.all(phones.map((p, i) => addStaff(S, `Parallel ${i}`, p)));
    // Xato bo'lsa status bilan birga javob matni ham ko'rinsin (CI logida sababni darhol ko'rish uchun).
    expect(rs.map((r) => (r.status === 201 ? 201 : `${r.status} ${r.text.slice(0, 200)}`))).toEqual(Array(12).fill(201));
    expect(await activeCount(S)).toBe(22);

    ok(await api('PATCH', `/staff/${blocked.id}`, { token: S.token, body: { is_active: true } }), 'unblock');
    expect(await activeCount(S)).toBe(23);
  }, 60_000);

  it('bir xil telefon bilan 6 ta parallel qo‘shish → faqat bittasi 201, qolganlari 409 PHONE_ALREADY_EXISTS; egasining telefoni — 409', async () => {
    const O = await register('SP');
    const p = phone();
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => addStaff(O, `Bir xil ${i}`, p)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    for (const r of rs.filter((x) => x.status !== 201)) {
      expect(r.status).toBe(409);
      expect(r.text).toContain('PHONE_ALREADY_EXISTS');
    }
    const list: any[] = ok(await api('GET', '/staff', { token: O.token }), 'list');
    expect(list.filter((x) => x.phone === p)).toHaveLength(1);

    const r = await addStaff(O, 'Egasi telefoni', O.phone);
    expect(r.status).toBe(409);
    expect(r.text).toContain('PHONE_ALREADY_EXISTS');
  }, 60_000);

  it('egasi xodimni tahrirlaydi va o‘chiradi: sessiya yopiladi, telefon bo‘shaydi, tarixdagi ism qoladi; begona salon — 404; xodim — 403', async () => {
    const p = phone();
    const st = ok(await addStaff(S, 'Ochiriladigan', p, '2468'), 'add');
    const t: string = ok(await api('POST', '/auth/login', { body: { phone: p, password: '2468' } }), 'login').access_token;
    const car = ok(
      await api('POST', '/cars', { token: t, body: { model: 'Cobalt', year: 2020, plate: '01D' + uniq().slice(0, 3) + 'DD', price: 0 } }),
      'car',
    );

    const ed = ok(await api('PATCH', `/staff/${st.id}`, { token: S.token, body: { name: 'Tahrirlangan', position: 'Menejer' } }), 'edit');
    expect(ed).toMatchObject({ name: 'Tahrirlangan', position: 'Menejer' });

    // Xodimning o'zi xodimlarni boshqara olmaydi; boshqa salon egasi bu xodimni ko'rmaydi.
    expect((await api('DELETE', `/staff/${st.id}`, { token: t })).status).toBe(403);
    const other = await register('SX');
    expect((await api('DELETE', `/staff/${st.id}`, { token: other.token })).status).toBe(404);

    const del = await api('DELETE', `/staff/${st.id}`, { token: S.token });
    expect(del.status).toBe(200);
    const list: any[] = ok(await api('GET', '/staff', { token: S.token }), 'list');
    expect(list.some((x) => x.id === st.id)).toBe(false);
    expect((await api('GET', '/cars', { token: t })).status).toBe(401);
    expect((await api('POST', '/auth/login', { body: { phone: p, password: '2468' } })).status).toBeGreaterThanOrEqual(400);
    expect((await api('DELETE', `/staff/${st.id}`, { token: S.token })).status).toBe(404);

    // Tarix: mashinadagi "kim olgan" ismi o'chirilgandan keyin ham saqlanadi.
    const after = ok(await api('GET', `/cars/${car.id}`, { token: S.token }), 'car after');
    expect(after.created_by).toMatchObject({ name: 'Ochiriladigan' });

    // Telefon bo'shadi — shu raqam bilan yangi xodim qo'shish mumkin.
    expect((await addStaff(S, 'Qayta', p, '1111')).status).toBe(201);
  }, 60_000);

  it('xodim: kim olgan/sotgan, individual tannarx/xarajat/foyda ko‘rinadi; umumiy hisobotlar 403', async () => {
    const O = await register('SO');
    const sPhone = phone();
    ok(await addStaff(O, 'Sardor sotuvchi', sPhone, '8642'), 'staff');
    const t: string = ok(await api('POST', '/auth/login', { body: { phone: sPhone, password: '8642' } }), 'login').access_token;

    // Xodim mashina qo'shadi va xarajatlar kiritadi: 10 000 + 300 + 100 + 50 = 10 450.
    const car = ok(
      await api('POST', '/cars', { token: t, body: { model: 'Malibu', year: 2021, plate: '01M' + uniq().slice(0, 3) + 'MM', price: 0 } }),
      'car',
    );
    expect(car.created_by).toMatchObject({ name: 'Sardor sotuvchi' });
    const items: Array<[string, number]> = [
      ['Mashina olingan narxi', 10000],
      ['Ta’mir', 300],
      ['Yuvish', 100],
      ['Transport', 50],
    ];
    for (const [title, amount] of items) {
      ok(await api('POST', `/cars/${car.id}/expenses`, { token: t, body: { date: today(), title, amount } }), 'exp');
    }
    const before = ok(await api('GET', `/cars/${car.id}`, { token: t }), 'car get');
    expect(before).toMatchObject({
      purchase_price: 10000,
      expenses_total: 450,
      cost_total: 10450,
      total_expenses: 10450,
      profit: null,
    });

    // Xodim sotadi (naqd, 12 000) → foyda 1 550; sotgan — xodim (tokendan).
    ok(
      await api('POST', '/sales', { token: t, body: { car_id: car.id, buyer_name: 'Jasur', type: 'cash', sale_date: today(), price: 12000 } }),
      'sale',
    );
    for (const tok of [t, O.token]) {
      const c = ok(await api('GET', `/cars/${car.id}`, { token: tok }), 'car after');
      expect(c).toMatchObject({ purchase_price: 10000, cost_total: 10450, profit: 1550, created_by: { name: 'Sardor sotuvchi' } });
      expect(c.sale).toMatchObject({ buyer_name: 'Jasur', type: 'cash', price: 12000, sold_by: { name: 'Sardor sotuvchi' } });
      expect(['active', 'closed']).toContain(c.sale.status);
      const listed: any[] = ok(await api('GET', '/cars?status=sold', { token: tok }), 'cars').data ?? [];
      expect(listed.find((x) => x.id === car.id)).toMatchObject({ profit: 1550, cost_total: 10450 });
    }
    // Xodim "Mashina olingan narxi" xarajat yozuvini ham ko'radi.
    const exps: any[] = ok(await api('GET', `/cars/${car.id}/expenses`, { token: t }), 'exps');
    expect(exps.map((e) => e.title)).toContain('Mashina olingan narxi');

    // Egasi qo'shgan mashina — created_by = egasi.
    const own = await newCar(O);
    expect(own.created_by).toBeTruthy();
    expect(own.created_by.name).not.toBe('Sardor sotuvchi');

    // Umumiy hisobot/xarajat/sozlama/xodimlar — xodimga yopiq.
    for (const p of ['/reports/cash', '/reports/today-payments', '/reports/month', '/overheads', '/settings', '/staff']) {
      expect((await api('GET', p, { token: t })).status, p).toBe(403);
    }
    // S-8: to'lovlar jurnali xodimga ochiq, lekin summa yig'indisi yo'q (faqat sahifalash meta).
    const pays = await api('GET', '/payments', { token: t });
    expect(pays.status).toBe(200);
    expect(JSON.stringify(pays.body.meta ?? pays.data?.meta ?? {})).not.toMatch(/amount|sum|profit/i);
  }, 60_000);
});

describe.skipIf(!BASE || !process.env.E2E_ADMIN_LOGIN)('A-1 · admin: obuna oyi va narxi', () => {
  let adminToken: string;
  const tashkentYmd = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
  const addMonths = (ymd: string, m: number) => {
    const [y, mo, d] = ymd.split('-').map(Number);
    const total = y * 12 + (mo - 1) + m;
    const ny = Math.floor(total / 12);
    const nm = total % 12;
    const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
    return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  };

  beforeAll(async () => {
    const lr = await api('POST', '/admin/auth/login', {
      body: { login: process.env.E2E_ADMIN_LOGIN, password: process.env.E2E_ADMIN_PASSWORD },
    });
    adminToken = ok(lr, 'admin login').access_token ?? lr.data.token;
  });

  it('yaratish: months/price majburiy va tekshiriladi; paid_until = bugun + months; uzaytirish muddat ustiga qo‘shadi', async () => {
    const base = { dealership_name: 'Obuna ' + uniq(), phone: phone(), password: '1234' };
    const bad = [
      {},
      { months: 0, price: 10 },
      { months: 121, price: 10 },
      { months: 3, price: -1 },
      { months: 2.5, price: 10 },
      { months: 3, price: 9.99 },
    ];
    for (const extra of bad) {
      const r = await api('POST', '/admin/dealerships', { token: adminToken, body: { ...base, ...extra } });
      expect(r.status, JSON.stringify(extra)).toBe(400);
    }
    const created = ok(
      await api('POST', '/admin/dealerships', { token: adminToken, body: { ...base, months: 3, price: 90 } }),
      'create',
    );
    const todayYmd = tashkentYmd(new Date());
    expect(created).toMatchObject({ paid_until: addMonths(todayYmd, 3), subscription_months: 3, subscription_price: 90 });

    const sub = (body: unknown, id = created.id) =>
      api('POST', `/admin/dealerships/${id}/subscription`, { token: adminToken, body });
    const ext = ok(await sub({ months: 2, price: 60 }), 'extend');
    expect(ext).toMatchObject({ paid_until: addMonths(todayYmd, 5), subscription_months: 2, subscription_price: 60 });
    expect((await sub({ months: 0, price: 1 })).status).toBe(400);
    expect((await sub({ months: 1 })).status).toBe(400);

    // Ikki parallel uzaytirish — ikkalasi ham qo'shiladi (qator qulfi, yo'qolmaydi).
    const two = await Promise.all([sub({ months: 1, price: 30 }), sub({ months: 1, price: 30 })]);
    expect(two.map((r) => r.status)).toEqual([200, 200]);
    const list = ok(
      await api('GET', `/admin/dealerships?search=${encodeURIComponent(base.dealership_name)}`, { token: adminToken }),
      'list',
    );
    const row = list.items.find((x: any) => x.id === created.id);
    expect(row.paid_until).toBe(addMonths(addMonths(addMonths(todayYmd, 5), 1), 1));
    expect(row).toMatchObject({ subscription_months: 1, subscription_price: 30 });
    expect(row.subscription_at).toBeTruthy();

    // Mavjud "aniq sana" usuli saqlangan.
    const fixed = ok(
      await api('PATCH', `/admin/dealerships/${created.id}`, { token: adminToken, body: { paid_until: '2030-01-31' } }),
      'patch',
    );
    expect(fixed.paid_until).toBe('2030-01-31');
    // Muddati o'tgan salonni uzaytirish — bugundan.
    ok(await api('PATCH', `/admin/dealerships/${created.id}`, { token: adminToken, body: { paid_until: '2026-01-31' } }), 'patch old');
    expect(ok(await sub({ months: 1, price: 30 }), 'extend expired').paid_until).toBe(addMonths(todayYmd, 1));
    // Yo'q salon — 404.
    expect((await sub({ months: 1, price: 1 }, '0b6c2a5e-1111-4222-8333-000000000000')).status).toBe(404);
  }, 60_000);
});

/**
 * 2026-12-03: mashina rangi (≤30 belgi, trim) va probeg (0…2 000 000 km, null) — validatsiya, PUT, sotuv javobi, multi-tenancy.
 */
describe.skipIf(!BASE)('R · mashina rangi va probegi', () => {
  let A: Salon;
  let B: Salon;
  let n = 100;
  const plate = () => '01R' + String(n++) + 'RR';
  const car = (s: Salon, extra: Record<string, unknown>) =>
    api('POST', '/cars', { token: s.token, body: { model: 'Nexia', year: 2019, plate: plate(), price: 5000, ...extra } });

  beforeAll(async () => {
    [A, B] = await Promise.all([register('RA'), register('RB')]);
  }, 30_000);

  it('qo‘shish: rang trim qilinadi, raqamli matn probegi songa aylanadi; kiritilmasa "" va null', async () => {
    const c = ok(await car(A, { color: '  Oq  ', mileage: '120000' }), 'car');
    expect([c.color, c.mileage]).toEqual(['Oq', 120000]);
    const got = ok(await api('GET', `/cars/${c.id}`, { token: A.token }), 'get');
    expect([got.color, got.mileage]).toEqual(['Oq', 120000]);
    const bare = ok(await car(A, {}), 'bare');
    expect([bare.color, bare.mileage]).toEqual(['', null]);
    const zero = ok(await car(A, { mileage: 0, color: '' }), 'zero');
    expect([zero.color, zero.mileage]).toEqual(['', 0]);
  });

  it('noto‘g‘ri rang/probeg — 400 (DB ga yetmaydi)', async () => {
    const bad: Record<string, unknown>[] = [
      { color: 'x'.repeat(31) },
      { color: ['Oq'] },
      { mileage: -1 },
      { mileage: 2_000_001 },
      { mileage: 1.5 },
      { mileage: 'abc' },
      { mileage: '-5' },
      { mileage: { $gt: 0 } },
    ];
    for (const b of bad) expect((await car(A, b)).status, JSON.stringify(b)).toBe(400);
    expect((await car(A, { color: 'x'.repeat(30), mileage: 2_000_000 })).status).toBe(201);
  });

  it('PUT: probeg null/"" bilan o‘chiriladi, rang yangilanadi; begona salon — 404 va o‘zgarmaydi', async () => {
    const c = ok(await car(A, { color: 'Qora', mileage: 5000 }), 'car');
    const put = (s: Salon, body: Record<string, unknown>) => api('PUT', `/cars/${c.id}`, { token: s.token, body });

    expect((await put(B, { color: 'Buzilgan', mileage: 1 })).status).toBe(404);
    expect((await put(A, { mileage: -10 })).status).toBe(400);
    let got = ok(await api('GET', `/cars/${c.id}`, { token: A.token }), 'get');
    expect([got.color, got.mileage]).toEqual(['Qora', 5000]);

    expect([ok(await put(A, { color: ' Kumush ', mileage: '7000' }), 'put').color]).toEqual(['Kumush']);
    got = ok(await api('GET', `/cars/${c.id}`, { token: A.token }), 'get');
    expect([got.color, got.mileage]).toEqual(['Kumush', 7000]);

    ok(await put(A, { mileage: null }), 'null');
    expect(ok(await api('GET', `/cars/${c.id}`, { token: A.token }), 'get').mileage).toBeNull();
    ok(await put(A, { mileage: 9 }), 'nine');
    ok(await put(A, { mileage: '' }), 'empty');
    got = ok(await api('GET', `/cars/${c.id}`, { token: A.token }), 'get');
    expect([got.color, got.mileage]).toEqual(['Kumush', null]);
  });

  it('sotuv javobida mashina rangi/probegi; B ga ko‘rinmaydi', async () => {
    const c = ok(await car(A, { color: 'Oq', mileage: 42000 }), 'car');
    const sale = await newPlanSale(A, c.id);
    const s = ok(await api('GET', `/sales/${sale.id}`, { token: A.token }), 'sale');
    expect([s.car.color, s.car.mileage]).toEqual(['Oq', 42000]);
    expect((await api('GET', `/sales/${sale.id}`, { token: B.token })).status).toBe(404);
    expect((await api('GET', `/cars/${c.id}`, { token: B.token })).status).toBe(404);
  });
});
