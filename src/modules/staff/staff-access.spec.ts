import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Reflector } from '@nestjs/core';
import bcrypt from 'bcrypt';
import { of, lastValueFrom } from 'rxjs';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { OWNER_ONLY_KEY } from '../../common/decorators/staff-access.decorator.js';
import { stripForStaff } from '../../common/helpers/staff-access.helper.js';
import { StaffResponseInterceptor } from '../../common/interceptors/staff-response.interceptor.js';
import { JwtStrategy } from '../../common/strategies/jwt.strategy.js';
import { formatCreatedBy } from '../../common/helpers/format.helper.js';
import { AuthService } from '../auth/auth.service.js';
import { ipAttemptsMap, phoneAttemptsMap } from '../auth/auth-lockout.js';
import { ReportsController } from '../reports/reports.controller.js';
import { OverheadsController } from '../overheads/overheads.controller.js';
import { SalesController } from '../sales/sales.controller.js';
import { PaymentsController } from '../payments/payments.controller.js';
import { CarsController } from '../cars/cars.controller.js';
import { SettingsController } from '../settings/settings.controller.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';

const reflector = new Reflector();

function ctxFor(user: unknown, handler: (...args: any[]) => unknown = () => {}, cls: any = class {}) {
  const req = { user };
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

async function codeOf(p: Promise<unknown> | (() => unknown)) {
  try {
    await (typeof p === 'function' ? p() : p);
    return 'ok';
  } catch (e: any) {
    return `${e.getStatus?.()} ${e.response?.code}`;
  }
}

const staffUser = { role: 'STAFF', userId: 's-1', dealershipId: 'd-1', isStaff: true };
const ownerUser = { role: 'OWNER', userId: 'd-1', dealershipId: 'd-1', isStaff: false };

describe('F1: xodim taqiqlangan yo‘lda — 403 FORBIDDEN_FOR_STAFF', () => {
  const proto = Object.getPrototypeOf(JwtAuthGuard.prototype);

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(proto, 'canActivate').mockResolvedValue(true);
  });

  it('OwnerOnly yo‘l: xodim 403, egasi o‘tadi', async () => {
    const guard = new JwtAuthGuard(reflector);
    const handler = SalesController.prototype.cancelSale;
    expect(await codeOf(guard.canActivate(ctxFor(staffUser, handler, SalesController)))).toBe(
      '403 FORBIDDEN_FOR_STAFF',
    );
    expect(await guard.canActivate(ctxFor(ownerUser, handler, SalesController))).toBe(true);
  });

  it('ruxsat etilgan yo‘l (sotuv yaratish) — xodim o‘tadi', async () => {
    const guard = new JwtAuthGuard(reflector);
    expect(
      await guard.canActivate(
        ctxFor(staffUser, SalesController.prototype.createSale, SalesController),
      ),
    ).toBe(true);
  });

  it('class darajasidagi OwnerOnly (Xodimlar bo‘limi) — xodim 403', async () => {
    const guard = new JwtAuthGuard(reflector);
    expect(
      await codeOf(
        guard.canActivate(ctxFor(staffUser, StaffController.prototype.list, StaffController)),
      ),
    ).toBe('403 FORBIDDEN_FOR_STAFF');
  });

  it('taqiqlangan barcha yo‘llar belgilangan (regressiyaga qarshi)', () => {
    const ownerOnly = (cls: any, method?: string) =>
      reflector.getAllAndOverride<boolean>(OWNER_ONLY_KEY, [
        method ? cls.prototype[method] : () => {},
        cls,
      ]) === true;
    expect(ownerOnly(ReportsController, 'getCashReport')).toBe(true);
    expect(ownerOnly(ReportsController, 'getTodayPayments')).toBe(true);
    expect(ownerOnly(ReportsController, 'getMonthReport')).toBe(true);
    expect(ownerOnly(ReportsController, 'getProfitReport')).toBe(true);
    expect(ownerOnly(OverheadsController)).toBe(true);
    expect(ownerOnly(SettingsController)).toBe(true);
    expect(ownerOnly(StaffController)).toBe(true);
    expect(ownerOnly(SalesController, 'cancelSale')).toBe(true);
    expect(ownerOnly(SalesController, 'createLegacySale')).toBe(true);
    expect(ownerOnly(PaymentsController, 'voidPayment')).toBe(true);
    expect(ownerOnly(CarsController, 'deleteCar')).toBe(true);
    expect(ownerOnly(CarsController, 'deleteExpense')).toBe(true);
    // Xodimga ruxsat etilganlar
    expect(ownerOnly(SalesController, 'createSale')).toBe(false);
    expect(ownerOnly(PaymentsController, 'createPayment')).toBe(false);
    expect(ownerOnly(CarsController, 'addExpense')).toBe(false);
  });
});

describe('F1 → v3 (S-4): xodim individual tannarx/foydani ko‘radi, umumiy ko‘rsatkichlar yo‘q', () => {
  const car = {
    id: 'c-1',
    model: 'Cobalt',
    price: 12000,
    total_expenses: 9500,
    sale: { id: 's-1', price: 12000 },
  };
  const expenses = [
    { id: 'e-1', car_id: 'c-1', title: ' Mashina olingan narxi ', amount: 9000 },
    { id: 'e-2', car_id: 'c-1', title: 'Moy almashtirish', amount: 500 },
  ];

  it('stripForStaff: individual total_expenses/profit/olingan narx qoladi, umumiy (agregat) kalitlar olib tashlanadi', () => {
    const out = stripForStaff({
      success: true,
      data: {
        items: [car],
        expenses,
        report: { profit: 1, net_profit: 2, purchase_price: 3, total_profit: 4, overheads_total: 5 },
      },
    });
    expect(out.data.items[0]).toEqual(car);
    expect(out.data.expenses).toEqual(expenses);
    expect(out.data.report).toEqual({ profit: 1, purchase_price: 3 });
  });

  it('interceptor: xodimga tozalaydi, egasiga o‘zgarmaydi; Buffer tegilmaydi', async () => {
    const icpt = new StaffResponseInterceptor();
    const body = { data: car };
    const forStaff: any = await lastValueFrom(
      icpt.intercept(ctxFor(staffUser), { handle: () => of(body) }),
    );
    const forOwner: any = await lastValueFrom(
      icpt.intercept(ctxFor(ownerUser), { handle: () => of(body) }),
    );
    expect(forStaff.data.total_expenses).toBe(9500);
    expect(forOwner.data.total_expenses).toBe(9500);
    const agg: any = await lastValueFrom(
      icpt.intercept(ctxFor(staffUser), { handle: () => of({ data: { gross_profit: 1, x: 2 } }) }),
    );
    expect(agg.data).toEqual({ x: 2 });
    const aggOwner: any = await lastValueFrom(
      icpt.intercept(ctxFor(ownerUser), { handle: () => of({ data: { gross_profit: 1, x: 2 } }) }),
    );
    expect(aggOwner.data).toEqual({ gross_profit: 1, x: 2 });
    const buf = Buffer.from('x');
    expect(stripForStaff(buf)).toBe(buf);
  });
});

describe('F1: telefon butun tizimda yagona', () => {
  function makeStaffService() {
    const prisma: any = {
      dealership: {
        findUnique: vi.fn(async ({ where }: any) =>
          where.phone === '+998901112233' ? { id: 'd-1' } : null,
        ),
      },
      staff: {
        findUnique: vi.fn(async ({ where }: any) =>
          where.phone === '+998902223344' ? { id: 's-9' } : null,
        ),
        count: vi.fn(async () => 0),
        create: vi.fn(async ({ data }: any) => ({
          id: 's-new',
          isActive: true,
          lastLoginAt: null,
          createdAt: new Date('2026-12-01T10:00:00Z'),
          ...data,
        })),
      },
      auditLog: { create: vi.fn() },
      $queryRaw: vi.fn(async () => [{ id: 'd-1' }]),
      $transaction: vi.fn(async (fn: any) => fn(prisma)),
    };
    return { svc: new StaffService(prisma), prisma };
  }

  it('egasining telefoni bilan xodim — 409', async () => {
    const { svc } = makeStaffService();
    expect(
      await codeOf(svc.create('d-2', { name: 'Ali', phone: '+998901112233', pin: '1234' })),
    ).toBe('409 PHONE_ALREADY_EXISTS');
  });

  it('boshqa xodim telefoni — 409; yangi telefon — yaratiladi, PIN xeshlanadi', async () => {
    const { svc, prisma } = makeStaffService();
    expect(
      await codeOf(svc.create('d-1', { name: 'Ali', phone: '+998902223344', pin: '1234' })),
    ).toBe('409 PHONE_ALREADY_EXISTS');
    const res = await svc.create('d-1', {
      name: 'Vali',
      phone: '+998903334455',
      pin: '4321',
      position: 'Menejer',
    });
    expect(res).toMatchObject({ name: 'Vali', position: 'Menejer', is_active: true });
    expect(res).not.toHaveProperty('passwordHash');
    const data = prisma.staff.create.mock.calls[0][0].data;
    expect(await bcrypt.compare('4321', data.passwordHash)).toBe(true);
  });

  it('ro‘yxatdan o‘tish (register): xodim telefoni band — 409', async () => {
    const prisma: any = {
      dealership: { findUnique: vi.fn(async () => null) },
      staff: { findUnique: vi.fn(async () => ({ id: 's-1' })) },
    };
    const auth = new AuthService(prisma, {} as any);
    expect(
      await codeOf(
        auth.register({ name: 'Ali', phone: '+998901112233', password: '1234', dealership_name: 'X' }),
      ),
    ).toBe('409 PHONE_ALREADY_EXISTS');
  });
});

describe('F1: xodim tokeni — salon bloklangan / obuna tugagan / xodim bloklangan', () => {
  const base = {
    id: 's-1',
    dealershipId: 'd-1',
    name: 'Ali',
    phone: '+998901112233',
    position: '',
    isActive: true,
    passwordChangedAt: null,
    dealership: { id: 'd-1', name: 'Avto', isActive: true, status: 'ACTIVE', paidUntil: null },
  };
  function strategy(staff: any) {
    const prisma: any = { staff: { findUnique: vi.fn(async () => staff) } };
    return new JwtStrategy(prisma, { jwt: { accessTokenSecret: 'x'.repeat(40) } } as any);
  }
  const payload = { sub: 's-1', role: 'staff', dealership_id: 'd-1', phone: '' };

  it('faol xodim — role STAFF', async () => {
    const user: any = await strategy(base).validate(payload);
    expect(user).toMatchObject({ role: 'STAFF', userId: 's-1', dealershipId: 'd-1', isStaff: true });
  });

  it('P-7: xodim va salondan faqat kerakli ustunlar (parol hashi yo‘q)', async () => {
    const findUnique = vi.fn(async () => base);
    await new JwtStrategy({ staff: { findUnique } } as any, {
      jwt: { accessTokenSecret: 'x'.repeat(40) },
    } as any).validate(payload);
    const arg = (findUnique.mock.calls[0] as any[])[0];
    expect(arg.include).toBeUndefined();
    expect(arg.select.passwordHash).toBeUndefined();
    expect(arg.select.passwordChangedAt).toBe(true);
    expect(arg.select.dealership.select).toEqual({
      name: true,
      isActive: true,
      status: true,
      paidUntil: true,
    });
  });

  it('salon bloklangan — 403 DEALERSHIP_BLOCKED', async () => {
    const s = { ...base, dealership: { ...base.dealership, status: 'BLOCKED' } };
    expect(await codeOf(strategy(s).validate(payload))).toBe('403 DEALERSHIP_BLOCKED');
  });

  it('obuna tugagan — 403 SUBSCRIPTION_EXPIRED', async () => {
    const s = { ...base, dealership: { ...base.dealership, paidUntil: new Date('2026-01-01') } };
    expect(await codeOf(strategy(s).validate(payload))).toBe('403 SUBSCRIPTION_EXPIRED');
  });

  it('xodim bloklangan — 401 STAFF_BLOCKED; boshqa salon tokeni — 401', async () => {
    expect(await codeOf(strategy({ ...base, isActive: false }).validate(payload))).toBe(
      '401 STAFF_BLOCKED',
    );
    expect(
      await codeOf(strategy(base).validate({ ...payload, dealership_id: 'd-2' })),
    ).toBe('401 DEALERSHIP_NOT_FOUND');
  });
});

describe('F1: xodim kirishi (login)', () => {
  let hash: string;
  beforeEach(async () => {
    phoneAttemptsMap.clear();
    ipAttemptsMap.clear();
    hash ??= await bcrypt.hash('1234', 4);
  });

  function makeAuth(staffPatch: any = {}, dealershipPatch: any = {}) {
    const staff = {
      id: 's-1',
      dealershipId: 'd-1',
      name: 'Ali',
      phone: '+998901112233',
      position: 'Sotuvchi',
      passwordHash: hash,
      isActive: true,
      lockedUntil: null,
      passwordChangedAt: null,
      ...staffPatch,
      dealership: {
        id: 'd-1',
        name: 'Avto',
        isActive: true,
        status: 'ACTIVE',
        paidUntil: null,
        ...dealershipPatch,
      },
    };
    const prisma: any = {
      $queryRaw: vi.fn(async () => [{ failedAttempts: 1, lockedUntil: null }]),
      dealership: { findUnique: vi.fn(async () => null) },
      staff: { findUnique: vi.fn(async () => staff), update: vi.fn() },
      refreshToken: { create: vi.fn() },
    };
    const tokens: any = {
      generateTokens: vi.fn(async () => ({ access_token: 'a', refresh_token: 'r', expires_in: 1 })),
    };
    return { auth: new AuthService(prisma, tokens), prisma, tokens };
  }

  it('to‘g‘ri PIN — role staff, token sub = xodim id, refresh tokenda staff_id', async () => {
    const { auth, prisma, tokens } = makeAuth();
    const res: any = await auth.login({ phone: '+998901112233', password: '1234' }, '1.1.1.1');
    expect(res).toMatchObject({ id: 's-1', role: 'staff', dealership_id: 'd-1', dealership_name: 'Avto' });
    expect(tokens.generateTokens.mock.calls[0][0]).toMatchObject({
      sub: 's-1',
      role: 'staff',
      dealership_id: 'd-1',
    });
    expect(prisma.refreshToken.create.mock.calls[0][0].data).toMatchObject({
      dealershipId: 'd-1',
      staffId: 's-1',
    });
  });

  it('bloklangan salon xodimi kira olmaydi — 403 DEALERSHIP_BLOCKED', async () => {
    const { auth, tokens } = makeAuth({}, { status: 'BLOCKED' });
    expect(await codeOf(auth.login({ phone: '+998901112233', password: '1234' }, '1.1.1.2'))).toBe(
      '403 DEALERSHIP_BLOCKED',
    );
    expect(tokens.generateTokens).not.toHaveBeenCalled();
  });

  it('bloklangan xodim — 403 STAFF_BLOCKED; noto‘g‘ri PIN — 401', async () => {
    const { auth } = makeAuth({ isActive: false });
    expect(await codeOf(auth.login({ phone: '+998901112233', password: '1234' }, '1.1.1.3'))).toBe(
      '403 STAFF_BLOCKED',
    );
    const { auth: a2 } = makeAuth();
    expect(await codeOf(a2.login({ phone: '+998901112233', password: '0000' }, '1.1.1.4'))).toBe(
      '401 INVALID_CREDENTIALS',
    );
  });
});

describe('created_by', () => {
  it('formatCreatedBy: id + ism, eski yozuvda null', () => {
    expect(formatCreatedBy({ createdByUserId: 's-1', createdByName: 'Ali' })).toEqual({
      id: 's-1',
      name: 'Ali',
    });
    expect(formatCreatedBy({ createdByUserId: null })).toBeNull();
  });
});
