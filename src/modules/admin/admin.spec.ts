import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { AdminAuthService, adminLoginAttemptsMap } from './admin-auth.service.js';
import { readAdminConfig, resetAdminConfigCache } from './admin-config.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  endOfTashkentDay,
  isValidYmd,
  subscriptionEnd,
  tashkentYmd,
} from './admin-dates.js';
import {
  AdminCreateDealershipDto,
  AdminExtendSubscriptionDto,
} from './dto/admin.dto.js';
import { AdminGuard } from './admin.guard.js';
import { AdminService, statusWhere } from './admin.service.js';
import { phoneAttemptsMap } from '../auth/auth-lockout.js';

const PASSWORD = 'AdminTest2026!';
const HASH = bcrypt.hashSync(PASSWORD, 4);
const SECRET = 'admin-test-secret-0123456789abcdef-xyz';
const ENV = {
  ADMIN_LOGIN: 'admin',
  ADMIN_PASSWORD_HASH: HASH,
  ADMIN_JWT_SECRET: SECRET,
};

async function code(p: Promise<unknown>) {
  try {
    await p;
    return 'OK';
  } catch (err: any) {
    return `${err.getStatus?.()} ${err.response?.code ?? err.response?.error ?? ''}`.trim();
  }
}

const saved = { ...process.env };
function useEnv(env: Record<string, string | undefined>) {
  for (const k of ['ADMIN_LOGIN', 'ADMIN_PASSWORD_HASH', 'ADMIN_JWT_SECRET', 'ADMIN_ALLOWED_IPS']) {
    delete process.env[k];
  }
  Object.assign(process.env, env);
  resetAdminConfigCache();
}

beforeEach(() => {
  adminLoginAttemptsMap.clear();
  useEnv(ENV);
});
afterAll(() => {
  process.env = saved;
  resetAdminConfigCache();
});

describe('readAdminConfig', () => {
  it('uchalasi to\'g\'ri — yoqiq', () => {
    expect(readAdminConfig(ENV as any).enabled).toBe(true);
  });

  it('biri yo\'q yoki noto\'g\'ri — o\'chiq (sababi bilan)', () => {
    expect(readAdminConfig({} as any)).toMatchObject({ enabled: false });
    expect(readAdminConfig({ ...ENV, ADMIN_PASSWORD_HASH: 'parol' } as any).enabled).toBe(false);
    expect(readAdminConfig({ ...ENV, ADMIN_JWT_SECRET: 'qisqa' } as any).enabled).toBe(false);
    expect(
      readAdminConfig({ ...ENV, JWT_ACCESS_TOKEN_SECRET_KEY: SECRET } as any).reason,
    ).toMatch(/farq/);
  });

  it('ADMIN_ALLOWED_IPS ro\'yxati', () => {
    expect(
      readAdminConfig({ ...ENV, ADMIN_ALLOWED_IPS: ' 1.2.3.4, ::ffff:5.6.7.8 ' } as any).allowedIps,
    ).toEqual(['1.2.3.4', '5.6.7.8']);
  });
});

describe('AdminAuthService.login', () => {
  it('to\'g\'ri login — 12 soatlik token', async () => {
    const res = await new AdminAuthService().login('admin', PASSWORD, '1.1.1.1');
    expect(res.expires_in).toBe(12 * 3600);
    const p: any = new JwtService().decode(res.access_token);
    expect(p.typ).toBe('admin');
    expect(p.exp - p.iat).toBe(12 * 3600);
  });

  it('noto\'g\'ri parol yoki login — 401 INVALID_CREDENTIALS', async () => {
    const auth = new AdminAuthService();
    expect(await code(auth.login('admin', 'xato', '1.1.1.2'))).toBe('401 INVALID_CREDENTIALS');
    expect(await code(auth.login('boshqa', PASSWORD, '1.1.1.2'))).toBe('401 INVALID_CREDENTIALS');
  });

  it('IP bo\'yicha 5 xato → 429, to\'g\'ri parol ham; boshqa IP kira oladi', async () => {
    const auth = new AdminAuthService();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => code(auth.login('admin', 'xato', '2.2.2.2'))),
    );
    expect(results.filter((r) => r === '401 INVALID_CREDENTIALS')).toHaveLength(4);
    expect(results.filter((r) => r === '429 TOO_MANY_ATTEMPTS')).toHaveLength(4);
    expect(await code(auth.login('admin', PASSWORD, '2.2.2.2'))).toBe('429 TOO_MANY_ATTEMPTS');
    expect(await code(auth.login('admin', PASSWORD, '3.3.3.3'))).toBe('OK');
  });

  it('muvaffaqiyatli kirish xato hisobini qaytaradi', async () => {
    const auth = new AdminAuthService();
    for (let i = 0; i < 4; i++) await code(auth.login('admin', 'xato', '4.4.4.4'));
    await auth.login('admin', PASSWORD, '4.4.4.4');
    expect(await code(auth.login('admin', 'xato', '4.4.4.4'))).toBe('401 INVALID_CREDENTIALS');
  });
});

describe('AdminGuard', () => {
  function ctx(headers: Record<string, string> = {}, login = false, ip = '127.0.0.1') {
    const req: any = { method: 'GET', originalUrl: '/api/v1/admin/stats', headers, ip };
    const reflector: any = { getAllAndOverride: () => login };
    const guard = new AdminGuard(reflector, new AdminAuthService());
    const context: any = {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => null,
      getClass: () => null,
    };
    return { run: () => guard.canActivate(context), req };
  }

  it('admin sozlanmagan — hamma yo\'l 404 (login ham)', async () => {
    useEnv({});
    expect(await code(ctx({}, true).run())).toBe('404 Not Found');
    expect(await code(ctx({}).run())).toBe('404 Not Found');
  });

  it('ADMIN_ALLOWED_IPS da yo\'q IP — 404', async () => {
    useEnv({ ...ENV, ADMIN_ALLOWED_IPS: '10.0.0.1' });
    expect(await code(ctx({}, true, '9.9.9.9').run())).toBe('404 Not Found');
    expect(await code(ctx({}, true, '::ffff:10.0.0.1').run())).toBe('OK');
  });

  it('tokensiz / diler tokeni / boshqa kalit — 401 ADMIN_UNAUTHORIZED', async () => {
    const jwt = new JwtService();
    const dealerToken = jwt.sign(
      { sub: '0b6c2a5e-1111-4222-8333-444455556666', role: 'owner' },
      { secret: 'localdevaccesssecretkey1234567890abcdef' },
    );
    const dealerTokenSameSecret = jwt.sign(
      { sub: '0b6c2a5e-1111-4222-8333-444455556666', role: 'owner' },
      { secret: SECRET, audience: 'avtohisob-admin' },
    );
    expect(await code(ctx({}).run())).toBe('401 ADMIN_UNAUTHORIZED');
    expect(await code(ctx({ authorization: `Bearer ${dealerToken}` }).run())).toBe(
      '401 ADMIN_UNAUTHORIZED',
    );
    expect(await code(ctx({ authorization: `Bearer ${dealerTokenSameSecret}` }).run())).toBe(
      '401 ADMIN_UNAUTHORIZED',
    );
  });

  it('admin tokeni — o\'tadi; muddati o\'tgani — 401', async () => {
    const { access_token } = await new AdminAuthService().login('admin', PASSWORD, '5.5.5.5');
    const ok = ctx({ authorization: `Bearer ${access_token}` });
    expect(await code(ok.run())).toBe('OK');
    expect(ok.req.admin.sub).toBe('admin');

    const expired = new JwtService().sign(
      { sub: 'admin', typ: 'admin' },
      { secret: SECRET, audience: 'avtohisob-admin', expiresIn: -10 },
    );
    expect(await code(ctx({ authorization: `Bearer ${expired}` }).run())).toBe(
      '401 ADMIN_UNAUTHORIZED',
    );
  });
});

describe('Sanalar va filtrlar', () => {
  it('obuna Toshkent kuni oxirigacha', () => {
    const d = endOfTashkentDay('2027-01-31');
    expect(d.toISOString()).toBe('2027-01-31T18:59:59.999Z');
    expect(tashkentYmd(d)).toBe('2027-01-31');
    expect(isValidYmd('2027-02-30')).toBe(false);
    expect(isValidYmd('2027-02-28')).toBe(true);
  });

  it('status filtri: active / blocked / expired', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    expect(statusWhere('blocked', now)).toEqual({ status: 'BLOCKED' });
    expect(statusWhere('expired', now)).toEqual({ status: 'ACTIVE', paidUntil: { lt: now } });
    expect(statusWhere('active', now)).toEqual({
      status: 'ACTIVE',
      OR: [{ paidUntil: null }, { paidUntil: { gte: now } }],
    });
    expect(statusWhere(undefined, now)).toEqual({});
  });
});

describe('AdminService', () => {
  const actor = { login: 'admin', ip: '127.0.0.1' };
  const base = {
    id: '0b6c2a5e-1111-4222-8333-444455556666',
    name: 'Salon A',
    ownerName: 'Ali',
    phone: '+998901112233',
    status: 'ACTIVE',
    paidUntil: null as Date | null,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    lastLoginAt: null,
    _count: { cars: 2, sales: 1 },
  };

  function makeService(row: any = { ...base }) {
    const audit: any[] = [];
    const tx: any = {
      dealership: {
        create: vi.fn(async ({ data }: any) => ({ ...base, ...data, id: base.id })),
        update: vi.fn(async ({ data }: any) => Object.assign(row, data)),
      },
      refreshToken: { updateMany: vi.fn(async () => ({ count: 2 })) },
      auditLog: { create: vi.fn(async ({ data }: any) => audit.push(data)) },
    };
    const prisma: any = {
      dealership: {
        findUnique: vi.fn(async ({ where }: any) =>
          row && (where.id === row.id || where.phone === row.phone) ? row : null,
        ),
      },
      // Xodim telefoni (telefon egalar va xodimlar orasida yagona).
      staff: {
        findUnique: vi.fn(async ({ where }: any) =>
          where.phone === '+998905554433' ? { id: 'staff-1' } : null,
        ),
      },
      $transaction: vi.fn(async (fn: any) => fn(tx)),
    };
    return { svc: new AdminService(prisma), prisma, tx, audit, row };
  }

  it('band telefon — 409 PHONE_ALREADY_EXISTS', async () => {
    const { svc } = makeService();
    expect(
      await code(
        svc.create(
          { dealership_name: 'Yangi', owner_name: 'Vali', phone: base.phone, password: '1234', months: 1, price: 30 },
          actor,
        ),
      ),
    ).toBe('409 PHONE_ALREADY_EXISTS');
  });

  it('xodimda band telefon — 409 PHONE_ALREADY_EXISTS (telefon butun tizimda yagona)', async () => {
    const { svc } = makeService(null);
    expect(
      await code(
        svc.create(
          { dealership_name: 'Yangi', owner_name: 'Vali', phone: '+998905554433', password: '1234', months: 1, price: 30 },
          actor,
        ),
      ),
    ).toBe('409 PHONE_ALREADY_EXISTS');
  });

  it('yaratish — PIN xeshlanadi, audit yoziladi, javob kelishuv ko\'rinishida', async () => {
    const { svc, tx, audit } = makeService(null);
    const res = await svc.create(
      {
        dealership_name: 'Yangi',
        owner_name: 'Vali',
        phone: '+998907776655',
        password: '1234',
        months: 3,
        price: 90,
      },
      actor,
    );
    const data = tx.dealership.create.mock.calls[0][0].data;
    expect(await bcrypt.compare('1234', data.passwordHash)).toBe(true);
    expect(res).toMatchObject({
      dealership_name: 'Yangi',
      owner_name: 'Vali',
      phone: '+998907776655',
      status: 'active',
      // A-1: bugun + 3 oy (Toshkent), shu kun oxirigacha.
      paid_until: tashkentYmd(subscriptionEnd(null, 3)),
      subscription_months: 3,
      subscription_price: 90,
      cars_count: 0,
      sales_count: 0,
    });
    expect(data).toMatchObject({ subscriptionMonths: 3, subscriptionPrice: 90 });
    expect(data.subscriptionAt).toBeInstanceOf(Date);
    expect(audit[0]).toMatchObject({
      action: 'ADMIN_CREATE',
      payload: { by: 'admin', subscription: { months: 3, price: 90 } },
    });
  });

  it('bloklash va obuna muddati — audit bilan; noto\'g\'ri sana 400', async () => {
    const { svc, audit, row } = makeService();
    const res = await svc.update(base.id, { status: 'blocked' }, actor);
    expect(res.status).toBe('blocked');
    expect(row.blockedAt).toBeInstanceOf(Date);
    expect(audit[0].action).toBe('ADMIN_BLOCK');

    const res2 = await svc.update(base.id, { paid_until: '2027-03-31' }, actor);
    expect(res2.paid_until).toBe('2027-03-31');
    expect(audit[1].action).toBe('ADMIN_PAID_UNTIL');

    expect(await code(svc.update(base.id, { paid_until: '2027-02-30' }, actor))).toBe(
      '400 VALIDATION_ERROR',
    );
    const res3 = await svc.update(base.id, { paid_until: null }, actor);
    expect(res3.paid_until).toBeNull();
  });

  it('yo\'q diler — 404 DEALERSHIP_NOT_FOUND', async () => {
    const { svc } = makeService();
    expect(
      await code(svc.update('0b6c2a5e-1111-4222-8333-000000000000', { status: 'blocked' }, actor)),
    ).toBe('404 DEALERSHIP_NOT_FOUND');
    expect(
      await code(svc.resetPassword('0b6c2a5e-1111-4222-8333-000000000000', '1111', actor)),
    ).toBe('404 DEALERSHIP_NOT_FOUND');
  });

  it('PIN tiklash — parol versiyasi yangilanadi, refresh tokenlar bekor, xotiradagi blok olinadi', async () => {
    const { svc, tx, audit, row } = makeService();
    phoneAttemptsMap.set(`${base.phone}|6.6.6.6`, { attempts: 5, lockedUntil: Date.now() + 60000 });
    expect(await svc.resetPassword(base.id, '9876', actor)).toEqual({ ok: true });
    expect(row.passwordChangedAt).toBeInstanceOf(Date);
    expect(await bcrypt.compare('9876', row.passwordHash)).toBe(true);
    expect(tx.refreshToken.updateMany).toHaveBeenCalled();
    expect(audit[0].action).toBe('ADMIN_RESET_PIN');
    expect(phoneAttemptsMap.has(`${base.phone}|6.6.6.6`)).toBe(false);
  });
});

describe('AdminService.list — P-10: sonlar faqat sahifadagi salonlar bo‘yicha', () => {
  it('groupBy faqat sahifa id lari bilan; sanash qoidalari (o‘chirilgan mashina, bekor sotuv) saqlangan', async () => {
    const row = (id: string) => ({
      id,
      name: 'Salon ' + id,
      ownerName: null,
      phone: '+99890000000' + id.slice(-1),
      status: 'ACTIVE',
      paidUntil: null,
      createdAt: new Date('2026-11-01T00:00:00Z'),
      lastLoginAt: null,
    });
    const grp = (rows: Array<[string, number]>) =>
      vi.fn(async () => rows.map(([dealershipId, n]) => ({ dealershipId, _count: { _all: n } })));
    const prisma: any = {
      dealership: {
        count: vi.fn(async () => 2),
        findMany: vi.fn(async () => [row('d-1'), row('d-2')]),
      },
      car: { groupBy: grp([['d-1', 7]]) },
      sale: { groupBy: grp([['d-1', 3], ['d-2', 1]]) },
      staff: { groupBy: grp([['d-2', 4]]) },
    };
    const res = await new AdminService(prisma).list({ page: 1, limit: 20 } as any);

    expect(prisma.dealership.findMany.mock.calls[0][0].include).toBeUndefined();
    expect(prisma.car.groupBy.mock.calls[0][0].where).toEqual({
      dealershipId: { in: ['d-1', 'd-2'] },
      deletedAt: null,
    });
    expect(prisma.sale.groupBy.mock.calls[0][0].where).toEqual({
      dealershipId: { in: ['d-1', 'd-2'] },
      status: { not: 'CANCELLED' },
    });
    expect(prisma.staff.groupBy.mock.calls[0][0].where).toEqual({
      dealershipId: { in: ['d-1', 'd-2'] },
    });
    expect(res.items.map((i: any) => [i.id, i.cars_count, i.sales_count, i.staff_count])).toEqual([
      ['d-1', 7, 3, 0],
      ['d-2', 0, 1, 4],
    ]);
    expect(res.meta).toEqual({ page: 1, limit: 20, total: 2, total_pages: 1 });
  });

  it('bo‘sh sahifada qo‘shimcha so‘rov yo‘q', async () => {
    const prisma: any = {
      dealership: { count: vi.fn(async () => 0), findMany: vi.fn(async () => []) },
      car: { groupBy: vi.fn() },
      sale: { groupBy: vi.fn() },
      staff: { groupBy: vi.fn() },
    };
    const res = await new AdminService(prisma).list({} as any);
    expect(res.items).toEqual([]);
    expect(prisma.car.groupBy).not.toHaveBeenCalled();
  });
});

describe('A-1: obuna oyi va narxi', () => {
  const actor = { login: 'admin', ip: '127.0.0.1' };
  // Toshkent: 2026-12-02 10:00 (UTC 05:00)
  const NOW = new Date('2026-12-02T05:00:00Z');

  it('subscriptionEnd: bugundan / kelajakdagi paid_until dan / o‘tgan paid_until dan; oy oxiri qisqartiriladi', () => {
    expect(tashkentYmd(subscriptionEnd(null, 1, NOW))).toBe('2027-01-02');
    expect(tashkentYmd(subscriptionEnd(null, 12, NOW))).toBe('2027-12-02');
    expect(tashkentYmd(subscriptionEnd(null, 120, NOW))).toBe('2036-12-02');
    // shu kun oxirigacha (Toshkent 23:59:59.999)
    expect(subscriptionEnd(null, 1, NOW).toISOString()).toBe('2027-01-02T18:59:59.999Z');
    // hali tugamagan obuna — uning ustiga qo'shiladi
    expect(tashkentYmd(subscriptionEnd(endOfTashkentDay('2027-01-31'), 1, NOW))).toBe('2027-02-28');
    expect(tashkentYmd(subscriptionEnd(endOfTashkentDay('2027-12-31'), 2, NOW))).toBe('2028-02-29');
    // muddati o'tgan — bugundan
    expect(tashkentYmd(subscriptionEnd(endOfTashkentDay('2026-10-15'), 2, NOW))).toBe('2027-02-02');
    // Toshkentda kun almashgan payt (UTC 19:30 = Toshkent ertasi 00:30)
    expect(tashkentYmd(subscriptionEnd(null, 1, new Date('2026-12-31T19:30:00Z')))).toBe('2027-02-01');
  });

  it('DTO tekshiruvi: months 1–120 butun, price ≥ 0 butun, ikkalasi majburiy', async () => {
    const errs = async (cls: any, body: any) =>
      (await validate(plainToInstance(cls, body))).map((e) => e.property).sort();
    const ok = { dealership_name: 'Salon', phone: '+998901234567', password: '1234' };
    expect(await errs(AdminCreateDealershipDto, { ...ok, months: 12, price: 300 })).toEqual([]);
    expect(await errs(AdminCreateDealershipDto, { ...ok, months: '6', price: '0' })).toEqual([]);
    expect(await errs(AdminCreateDealershipDto, ok)).toEqual(['months', 'price']);
    expect(await errs(AdminCreateDealershipDto, { ...ok, months: 0, price: -1 })).toEqual([
      'months',
      'price',
    ]);
    expect(await errs(AdminExtendSubscriptionDto, { months: 121, price: 10.5 })).toEqual([
      'months',
      'price',
    ]);
    expect(await errs(AdminExtendSubscriptionDto, { months: 1.5, price: 'abc' })).toEqual([
      'months',
      'price',
    ]);
    expect(await errs(AdminExtendSubscriptionDto, { months: 120, price: 0 })).toEqual([]);
  });

  function extendService(paidUntil: Date | null, exists = true) {
    const audit: any[] = [];
    const row: any = {
      id: 'd-1',
      name: 'Salon',
      ownerName: null,
      phone: '+998901112233',
      status: 'ACTIVE',
      paidUntil,
      createdAt: new Date('2026-11-01T00:00:00Z'),
      lastLoginAt: null,
      _count: { cars: 0, sales: 0, staff: 0 },
    };
    const tx: any = {
      $queryRaw: vi.fn(async () => (exists ? [{ paid_until: paidUntil }] : [])),
      dealership: { update: vi.fn(async ({ data }: any) => Object.assign(row, data)) },
      auditLog: { create: vi.fn(async ({ data }: any) => audit.push(data)) },
    };
    const prisma: any = { $transaction: vi.fn(async (fn: any) => fn(tx)) };
    return { svc: new AdminService(prisma), tx, audit, row };
  }

  it('uzaytirish: hozirgi muddat ustiga qo‘shiladi, qator qulflanadi, narx/oy saqlanadi va auditga yoziladi', async () => {
    const future = subscriptionEnd(null, 2); // hali tugamagan
    const { svc, tx, audit } = extendService(future);
    const res = await svc.extendSubscription('d-1', { months: 6, price: 150 }, actor);
    expect(res.paid_until).toBe(tashkentYmd(subscriptionEnd(future, 6)));
    expect(res).toMatchObject({ subscription_months: 6, subscription_price: 150 });
    const sql = (tx.$queryRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toMatch(/FOR UPDATE/);
    expect(audit[0]).toMatchObject({
      action: 'ADMIN_SUBSCRIPTION',
      payload: {
        by: 'admin',
        subscription: { months: 6, price: 150, from: tashkentYmd(future), to: res.paid_until },
      },
    });
  });

  it('uzaytirish: muddati o‘tgan yoki cheklanmagan salon — bugundan; yo‘q salon — 404', async () => {
    const expired = extendService(endOfTashkentDay('2026-01-31'));
    const r1 = await expired.svc.extendSubscription('d-1', { months: 1, price: 30 }, actor);
    expect(r1.paid_until).toBe(tashkentYmd(subscriptionEnd(null, 1)));

    const unlimited = extendService(null);
    const r2 = await unlimited.svc.extendSubscription('d-1', { months: 12, price: 0 }, actor);
    expect(r2.paid_until).toBe(tashkentYmd(subscriptionEnd(null, 12)));
    expect(unlimited.audit[0].payload.subscription.from).toBeNull();

    const missing = extendService(null, false);
    expect(await code(missing.svc.extendSubscription('x', { months: 1, price: 1 }, actor))).toBe(
      '404 DEALERSHIP_NOT_FOUND',
    );
    expect(missing.tx.dealership.update).not.toHaveBeenCalled();
  });

  it('eski salon (obuna maydonlari null) — javobda null, buzilmaydi', async () => {
    const prisma: any = {
      dealership: { count: vi.fn(async () => 1), findMany: vi.fn(async () => [
        { id: 'd-9', name: 'Eski', ownerName: null, phone: '+998900000009', status: 'ACTIVE',
          paidUntil: null, createdAt: new Date(), lastLoginAt: null },
      ]) },
      car: { groupBy: vi.fn(async () => []) },
      sale: { groupBy: vi.fn(async () => []) },
      staff: { groupBy: vi.fn(async () => []) },
    };
    const res = await new AdminService(prisma).list({} as any);
    expect(res.items[0]).toMatchObject({
      subscription_months: null,
      subscription_price: null,
      subscription_at: null,
    });
  });
});
