import { ForbiddenException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';
import {
  LOCK_COUNT_RESET_MS,
  LOCK_DURATION_MS,
  MAX_FAILED_ATTEMPTS_PER_IP,
  MAX_FAILED_ATTEMPTS_PER_PHONE,
  formatLockDuration,
  ipAttemptsMap,
  phoneAttemptsMap,
  phoneLockDurationMs,
  recordFailure,
  tooManyAttempts,
} from './auth-lockout.js';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter.js';
import {
  dealershipAccessError,
  formatPaidUntil,
  subscriptionDaysLeft,
  subscriptionInfo,
} from './dealership-access.js';
import { hashToken } from './auth-tokens.js';
import { JwtStrategy } from '../../common/strategies/jwt.strategy.js';

const PIN = '4821';
const HASH = bcrypt.hashSync(PIN, 4);
const PHONE = '+998901112233';

function dealer(over: Record<string, unknown> = {}) {
  return {
    id: 'd-1',
    name: 'Salon A',
    phone: PHONE,
    passwordHash: HASH,
    role: 'OWNER',
    isActive: true,
    status: 'ACTIVE',
    paidUntil: null as Date | null,
    failedAttempts: 0,
    lockedUntil: null as Date | null,
    passwordChangedAt: null,
    ...over,
  };
}

/** `reservePhoneAttempt` dagi atomik UPDATE ning JS nusxasi (sinov uchun; SQL bilan bir xil qoida). */
function reserveSim(d: any, now: number) {
  if (!d) return [];
  const until = d.lockedUntil ? d.lockedUntil.getTime() : null;
  if (until !== null && until > now) return [];
  const max = MAX_FAILED_ATTEMPTS_PER_PHONE;
  const expired = until !== null && until <= now && d.failedAttempts >= max;
  const prev =
    until !== null && until <= now - LOCK_COUNT_RESET_MS ? 0 : (d.lockCount ?? 0);
  d.failedAttempts = expired ? 1 : d.failedAttempts + 1;
  if (d.failedAttempts >= max) {
    d.lockCount = prev + 1;
    d.lockedUntil = new Date(now + phoneLockDurationMs(prev));
  } else {
    d.lockCount = prev;
  }
  return [
    {
      failedAttempts: d.failedAttempts,
      lockedUntil: d.lockedUntil,
      lockCount: d.lockCount,
    },
  ];
}

function makeAuth(d: ReturnType<typeof dealer> | null) {
  const prisma: any = {
    $queryRaw: vi.fn(async () => reserveSim(d, Date.now())),
    dealership: {
      findUnique: vi.fn(async ({ where }: any) =>
        d && (where.phone === d.phone || where.id === d.id) ? { ...d } : null,
      ),
      update: vi.fn(async ({ data }: any) => {
        if (d) Object.assign(d, data);
        return d;
      }),
    },
    refreshToken: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };
  const tokens: any = {
    generateTokens: vi.fn(async () => ({
      access_token: 'a',
      refresh_token: 'r',
      expires_in: 86400,
    })),
    verifyRefreshToken: vi.fn(async () => ({ sub: 'd-1' })),
  };
  const notifications: any = { notifyLoginLocked: vi.fn(async () => null) };
  return {
    auth: new AuthService(prisma, tokens, notifications),
    prisma,
    tokens,
    notifications,
  };
}

async function code(p: Promise<unknown>) {
  try {
    await p;
    return 'OK';
  } catch (err: any) {
    return `${err.getStatus?.()} ${err.response?.code}`;
  }
}

beforeEach(() => {
  phoneAttemptsMap.clear();
  ipAttemptsMap.clear();
});

describe('dealershipAccessError', () => {
  const now = new Date('2026-12-01T07:00:00Z');

  it('faol va muddatsiz — ruxsat', () => {
    expect(dealershipAccessError({ status: 'ACTIVE', paidUntil: null }, now)).toBeNull();
  });

  it('bloklangan — 403 DEALERSHIP_BLOCKED (muddat bo\'lsa ham)', () => {
    const err = dealershipAccessError(
      { status: 'BLOCKED', paidUntil: new Date('2030-01-01') },
      now,
    )!;
    expect(err).toBeInstanceOf(ForbiddenException);
    expect((err.getResponse() as any).code).toBe('DEALERSHIP_BLOCKED');
    expect((err.getResponse() as any).message).toMatch(/bloklangan/);
  });

  it('muddat o\'tgan — 403 SUBSCRIPTION_EXPIRED, sana Toshkent bo\'yicha', () => {
    const paidUntil = new Date('2026-11-30T18:59:59.999Z'); // 30.11.2026 23:59 Toshkent
    const err = dealershipAccessError({ status: 'ACTIVE', paidUntil }, now)!;
    expect((err.getResponse() as any).code).toBe('SUBSCRIPTION_EXPIRED');
    expect((err.getResponse() as any).message).toContain('30.11.2026');
    expect(formatPaidUntil(paidUntil)).toBe('30.11.2026');
  });

  it('muddat kuni ichida hali ishlaydi', () => {
    const paidUntil = new Date('2026-12-01T18:59:59.999Z');
    expect(dealershipAccessError({ status: 'ACTIVE', paidUntil }, now)).toBeNull();
    // Oxirgi kun: Toshkent sanasi bo'yicha 0 kun qoldi (obuna bugun tugaydi).
    expect(subscriptionInfo(paidUntil, now)).toEqual({
      paid_until: '2026-12-01',
      days_left: 0,
    });
    expect(subscriptionInfo(null, now)).toBeNull();
  });

  it('qolgan kunlar Toshkent sanalari bo‘yicha (soatiga qaramay)', () => {
    const paidUntil = new Date('2026-12-15T18:59:59.999Z'); // 15.12.2026 23:59 Toshkent
    // 12.12 00:10 Toshkent va 12.12 23:50 Toshkent — ikkalasida ham 3 kun.
    expect(subscriptionDaysLeft(paidUntil, new Date('2026-12-11T19:10:00Z'))).toBe(3);
    expect(subscriptionDaysLeft(paidUntil, new Date('2026-12-12T18:50:00Z'))).toBe(3);
    // 14.12 23:30 Toshkent (UTC hali 14.12) — 1 kun; 15.12 00:30 Toshkent (UTC 14.12) — 0.
    expect(subscriptionDaysLeft(paidUntil, new Date('2026-12-14T18:30:00Z'))).toBe(1);
    expect(subscriptionDaysLeft(paidUntil, new Date('2026-12-14T19:30:00Z'))).toBe(0);
    // O'tib ketgan — 0 (manfiy emas).
    expect(subscriptionDaysLeft(paidUntil, new Date('2026-12-20T07:00:00Z'))).toBe(0);
  });
});

describe('AuthService.login — blok va obuna', () => {
  it('bloklangan diler to\'g\'ri PIN bilan — 403 DEALERSHIP_BLOCKED, token berilmaydi', async () => {
    const { auth, tokens } = makeAuth(dealer({ status: 'BLOCKED' }));
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '1.1.1.1'))).toBe(
      '403 DEALERSHIP_BLOCKED',
    );
    expect(tokens.generateTokens).not.toHaveBeenCalled();
  });

  it('bloklangan diler noto\'g\'ri PIN bilan — oddiy 401 (holat begonaga oshkor qilinmaydi)', async () => {
    const { auth } = makeAuth(dealer({ status: 'BLOCKED' }));
    expect(await code(auth.login({ phone: PHONE, password: '0000' }, '1.1.1.1'))).toBe(
      '401 INVALID_CREDENTIALS',
    );
  });

  it('obunasi tugagan — 403 SUBSCRIPTION_EXPIRED', async () => {
    const { auth } = makeAuth(dealer({ paidUntil: new Date(Date.now() - 1000) }));
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '1.1.1.1'))).toBe(
      '403 SUBSCRIPTION_EXPIRED',
    );
  });

  it('faol diler — kiradi, oxirgi kirish yoziladi, obuna ma\'lumoti qaytadi', async () => {
    const paidUntil = new Date(Date.now() + 10 * 86400000);
    const d = dealer({ paidUntil });
    const { auth } = makeAuth(d);
    const res: any = await auth.login({ phone: PHONE, password: PIN }, '1.1.1.1');
    expect(res.access_token).toBe('a');
    expect(res.subscription.days_left).toBe(10);
    expect((d as any).lastLoginAt).toBeInstanceOf(Date);
  });
});

describe('AuthService.login — telefon+IP va IP bo\'yicha cheklov', () => {
  it('bir IP\'dan 5 xato shu IP\'ni bloklaydi, boshqa IP\'dagi haqiqiy egasi kira oladi', async () => {
    const { auth } = makeAuth(dealer());
    for (let i = 0; i < 4; i++) {
      expect(await code(auth.login({ phone: PHONE, password: '0000' }, '6.6.6.6'))).toBe(
        '401 INVALID_CREDENTIALS',
      );
    }
    expect(await code(auth.login({ phone: PHONE, password: '0000' }, '6.6.6.6'))).toBe(
      '429 TOO_MANY_ATTEMPTS',
    );
    // To'g'ri PIN bilan ham hujumchi IP'si hali blokda
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '6.6.6.6'))).toBe(
      '429 TOO_MANY_ATTEMPTS',
    );
    // Egasi boshqa IP'dan
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '7.7.7.7'))).toBe('OK');
  });

  it('bir IP\'dan ko\'p raqamlarga xato — IP bloklanadi, boshqa IP\'ga ta\'sir qilmaydi', async () => {
    const { auth } = makeAuth(dealer());
    for (let i = 0; i < MAX_FAILED_ATTEMPTS_PER_IP; i++) {
      await code(
        auth.login({ phone: `+99890000${String(i).padStart(4, '0')}`, password: '0000' }, '6.6.6.6'),
      );
    }
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '6.6.6.6'))).toBe(
      '429 TOO_MANY_ATTEMPTS',
    );
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '7.7.7.7'))).toBe('OK');
  });

  it('raqam barcha IP\'lardan 15 xatodan keyin bazada bloklanadi', async () => {
    const d = dealer({ failedAttempts: MAX_FAILED_ATTEMPTS_PER_PHONE - 1 });
    const { auth } = makeAuth(d);
    expect(await code(auth.login({ phone: PHONE, password: '0000' }, '8.8.8.8'))).toBe(
      '429 TOO_MANY_ATTEMPTS',
    );
    expect(d.lockedUntil).toBeInstanceOf(Date);
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '9.9.9.9'))).toBe(
      '429 TOO_MANY_ATTEMPTS',
    );
  });

  it('hisob oynasi 15 daqiqa: oyna o\'tgach hisob noldan boshlanadi', () => {
    const map = new Map();
    const t0 = 1_000_000;
    for (let i = 0; i < 4; i++) expect(recordFailure(map, 'k', 5, t0)).toBe(false);
    expect(recordFailure(map, 'k', 5, t0 + LOCK_DURATION_MS + 1)).toBe(false);
    expect(map.get('k').attempts).toBe(1);
  });
});

describe('AuthService.login — parallel urinishlar (atomik band qilish)', () => {
  it("parallel noto'g'ri PIN'lar chegaradan oshmaydi (bir IP'dan 5 tadan ortig'i tekshirilmaydi)", async () => {
    const d = dealer();
    const { auth } = makeAuth(d);
    const results = await Promise.all(
      Array.from({ length: 12 }, () => code(auth.login({ phone: PHONE, password: '0000' }, '5.5.5.5'))),
    );
    expect(results.filter((r) => r === '401 INVALID_CREDENTIALS')).toHaveLength(4);
    expect(results.filter((r) => r === '429 TOO_MANY_ATTEMPTS')).toHaveLength(8);
    expect(d.failedAttempts).toBe(5);
  });

  it("ko'p IP'dan parallel 20 ta xato — bazada 15 tadan keyin blok, to'g'ri PIN ham 429", async () => {
    const d = dealer();
    const { auth } = makeAuth(d);
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        code(auth.login({ phone: PHONE, password: '0000' }, `10.0.0.${i}`)),
      ),
    );
    expect(d.failedAttempts).toBe(MAX_FAILED_ATTEMPTS_PER_PHONE);
    expect(d.lockedUntil).toBeInstanceOf(Date);
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '11.0.0.1'))).toBe(
      '429 TOO_MANY_ATTEMPTS',
    );
  });

  it('blok tugagach hisob noldan: bitta xato egasini qayta bloklamaydi', async () => {
    const d = dealer({
      failedAttempts: MAX_FAILED_ATTEMPTS_PER_PHONE,
      lockedUntil: new Date(Date.now() - 1000),
    });
    const { auth } = makeAuth(d);
    expect(await code(auth.login({ phone: PHONE, password: '0000' }, '12.0.0.1'))).toBe(
      '401 INVALID_CREDENTIALS',
    );
    expect(d.failedAttempts).toBe(1);
    // O'tgan blok vaqti saqlanadi (24 soatlik "unutish" uchun), lekin u blok emas.
    expect(d.lockedUntil!.getTime()).toBeLessThan(Date.now());
    expect(await code(auth.login({ phone: PHONE, password: PIN }, '12.0.0.1'))).toBe('OK');
    expect(d.failedAttempts).toBe(0);
  });
});

describe('AuthService.refresh — blok va obuna', () => {
  it('bloklangan dilerning refresh tokeni — 403, token bekor qilinmaydi', async () => {
    const d = dealer({ status: 'BLOCKED' });
    const { auth, prisma } = makeAuth(d);
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-1',
      tokenHash: hashToken('r'),
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      dealership: d,
    });
    expect(await code(auth.refresh({ refresh_token: 'r' }))).toBe('403 DEALERSHIP_BLOCKED');
    expect(prisma.refreshToken.update).not.toHaveBeenCalled();
  });

  it('obunasi tugagan — 403 SUBSCRIPTION_EXPIRED', async () => {
    const d = dealer({ paidUntil: new Date(Date.now() - 1000) });
    const { auth, prisma } = makeAuth(d);
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      dealership: d,
    });
    expect(await code(auth.refresh({ refresh_token: 'r' }))).toBe('403 SUBSCRIPTION_EXPIRED');
  });
});

describe('JwtStrategy — har bir so\'rovda', () => {
  function strategy(d: ReturnType<typeof dealer>) {
    const prisma: any = { dealership: { findUnique: vi.fn(async () => d) } };
    const config: any = { jwt: { accessTokenSecret: 'x'.repeat(40) } };
    return new JwtStrategy(prisma, config);
  }
  const payload = { sub: '0b6c2a5e-1111-4222-8333-444455556666', phone: PHONE, role: 'owner', pv: 0 } as any;

  it('bloklangan — 403 DEALERSHIP_BLOCKED', async () => {
    await expect(strategy(dealer({ status: 'BLOCKED' })).validate(payload)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: { code: 'DEALERSHIP_BLOCKED' },
    });
  });

  it('obunasi tugagan — 403 SUBSCRIPTION_EXPIRED', async () => {
    await expect(
      strategy(dealer({ paidUntil: new Date(Date.now() - 1) })).validate(payload),
    ).rejects.toMatchObject({ response: { code: 'SUBSCRIPTION_EXPIRED' } });
  });

  it('faol — foydalanuvchi qaytadi; o\'chirilgan — 401', async () => {
    await expect(strategy(dealer()).validate(payload)).resolves.toMatchObject({ dealershipId: 'd-1' });
    await expect(strategy(dealer({ isActive: false })).validate(payload)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('P-7: faqat kerakli ustunlar o‘qiladi (parol hashi yo‘q), kesh yo‘q — har so‘rov bazadan', async () => {
    const findUnique = vi.fn(async () => dealer());
    const s = new JwtStrategy({ dealership: { findUnique } } as any, {
      jwt: { accessTokenSecret: 'x'.repeat(40) },
    } as any);
    await s.validate(payload);
    await s.validate(payload);
    expect(findUnique).toHaveBeenCalledTimes(2);
    const select = (findUnique.mock.calls[0] as any[])[0].select;
    expect(select).toBeDefined();
    expect(select.passwordHash).toBeUndefined();
    for (const k of ['isActive', 'status', 'paidUntil', 'passwordChangedAt']) {
      expect(select[k]).toBe(true);
    }
  });
});

describe('S-1: o\'sib boruvchi blok, ishonchli qurilma, Retry-After', () => {
  const T0 = new Date('2026-12-02T08:00:00Z').getTime();
  let ipN = 0;
  const freshIp = () => `10.0.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  /** Raqam bloklanguncha har xil IP'lardan xato PIN; oxirgi javob (429) qaytadi. */
  async function lockOnce(auth: AuthService) {
    let err: any;
    for (let i = 0; i < MAX_FAILED_ATTEMPTS_PER_PHONE; i++) {
      try {
        await auth.login({ phone: PHONE, password: '0000' }, freshIp());
      } catch (e) {
        err = e;
      }
    }
    return err;
  }

  it('bloklar o\'sadi: 15 daq → 1 soat → 24 soat; har blokda egasiga bildirishnoma', async () => {
    const d = dealer();
    const { auth, notifications } = makeAuth(d);

    const first = await lockOnce(auth);
    expect(first.getStatus()).toBe(429);
    expect(first.response.retry_after).toBe(15 * 60);
    expect(first.response.message).toContain('15 daqiqa');

    vi.setSystemTime(d.lockedUntil!.getTime() + 1000);
    const second = await lockOnce(auth);
    expect(second.response.retry_after).toBe(60 * 60);
    expect(second.response.message).toContain('1 soat');

    vi.setSystemTime(d.lockedUntil!.getTime() + 1000);
    const third = await lockOnce(auth);
    expect(third.response.retry_after).toBe(24 * 60 * 60);

    expect(notifications.notifyLoginLocked).toHaveBeenCalledTimes(3);
    expect(notifications.notifyLoginLocked.mock.calls[0][0]).toMatchObject({
      dealershipId: 'd-1',
      who: { kind: 'owner' },
    });

    // Bloklangan paytda to'g'ri PIN ham 429 (begona qurilmadan), Retry-After bilan.
    expect(await code(auth.login({ phone: PHONE, password: PIN }, freshIp()))).toBe(
      '429 TOO_MANY_ATTEMPTS',
    );
  });

  it('ko\'p IP\'li hujum: bir sutkada PIN tekshiruviga ~45 urinish (avval ~1 440)', async () => {
    // Hujumchi har soniyada yangi IP'dan urinadi, blok paytida esa blok tugashini kutadi.
    const d = dealer();
    const { auth } = makeAuth(d);
    let checked = 0; // raqam bloklanmagan, PIN tekshiruviga yetgan urinishlar
    let t = T0;
    while (t < T0 + 24 * 60 * 60 * 1000) {
      vi.setSystemTime(t);
      const wasLocked = !!d.lockedUntil && d.lockedUntil.getTime() > t;
      await auth.login({ phone: PHONE, password: '0000' }, freshIp()).catch(() => null);
      if (!wasLocked) checked++;
      t = d.lockedUntil && d.lockedUntil.getTime() > t ? d.lockedUntil.getTime() : t + 1000;
    }
    // 15 (→15 daq) + 15 (→1 soat) + 15 (→24 soat) = 45; avvalgi qoida bilan ~1 440 edi.
    expect(checked).toBe(MAX_FAILED_ATTEMPTS_PER_PHONE * 3);
  });

  it('muvaffaqiyatli kirish va 24 soat tinchlik bloklar sonini nolga tushiradi', async () => {
    const d = dealer();
    const { auth } = makeAuth(d);
    await lockOnce(auth);
    vi.setSystemTime(d.lockedUntil!.getTime() + 1000);
    expect(await code(auth.login({ phone: PHONE, password: PIN }, freshIp()))).toBe('OK');
    expect(d).toMatchObject({ failedAttempts: 0, lockedUntil: null, lockCount: 0 });

    const again = await lockOnce(auth);
    expect(again.response.retry_after).toBe(15 * 60);
    vi.setSystemTime(d.lockedUntil!.getTime() + LOCK_COUNT_RESET_MS + 1000);
    const afterQuiet = await lockOnce(auth);
    expect(afterQuiet.response.retry_after).toBe(15 * 60);
  });

  it('ishonchli qurilma (shu raqamning refresh tokeni) raqam bloki ostida ham kiradi, blokni olib tashlamaydi', async () => {
    const d = dealer();
    const { auth, prisma } = makeAuth(d);
    await lockOnce(auth);
    const lockedUntil = d.lockedUntil;

    prisma.refreshToken.findUnique.mockImplementation(async ({ where }: any) =>
      where.tokenHash === hashToken('good-rt')
        ? {
            staffId: null,
            revokedAt: null,
            expiresAt: new Date(T0 + 86_400_000),
            dealership: { phone: PHONE },
            staff: null,
          }
        : null,
    );
    const calls = prisma.$queryRaw.mock.calls.length;

    // Begona token yoki tokensiz — 429.
    expect(
      await code(auth.login({ phone: PHONE, password: PIN, refresh_token: 'other' }, '9.9.9.9')),
    ).toBe('429 TOO_MANY_ATTEMPTS');
    // Ishonchli qurilma — kiradi, raqam hisobiga yozilmaydi, hujum bloki saqlanadi.
    expect(
      await code(auth.login({ phone: PHONE, password: PIN, refresh_token: 'good-rt' }, '9.9.9.9')),
    ).toBe('OK');
    expect(prisma.$queryRaw.mock.calls.length).toBe(calls + 1); // faqat begona urinish band qildi
    expect(d.lockedUntil).toEqual(lockedUntil);

    // Boshqa raqamning tokeni ishonchli emas.
    prisma.refreshToken.findUnique.mockResolvedValue({
      staffId: null,
      revokedAt: null,
      expiresAt: new Date(T0 + 86_400_000),
      dealership: { phone: '+998900000000' },
      staff: null,
    });
    expect(
      await code(auth.login({ phone: PHONE, password: PIN, refresh_token: 'x' }, '9.9.9.9')),
    ).toBe('429 TOO_MANY_ATTEMPTS');
  });

  it('429 javobida Retry-After sarlavhasi va error.retry_after', () => {
    const res: any = {
      setHeader: vi.fn(),
      status: vi.fn(() => res),
      json: vi.fn(),
    };
    const host: any = {
      switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({}) }),
    };
    new HttpExceptionFilter().catch(tooManyAttempts('x', 3600), host);
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '3600');
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json.mock.calls[0][0].error).toMatchObject({
      code: 'TOO_MANY_ATTEMPTS',
      retry_after: 3600,
    });
  });

  it('muddat matni', () => {
    expect(formatLockDuration(15)).toBe('15 daqiqa');
    expect(formatLockDuration(60)).toBe('1 soat');
    expect(formatLockDuration(1440)).toBe('24 soat');
    expect(formatLockDuration(125)).toBe('2 soat 5 daqiqa');
  });
});
