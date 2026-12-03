import { describe, expect, it, vi } from 'vitest';
import { CarsService } from '../cars/cars.service.js';
import { carCostFields, formatCar } from '../cars/cars-format.js';
import { expenseTotals } from '../cars/cars-expenses.js';
import { DevicesController } from '../devices/devices.controller.js';
import { DevicesService } from '../devices/devices.service.js';
import {
  NotificationsService,
  OWNER_ONLY_NOTIFICATION_TYPES,
} from '../notifications/notifications.service.js';
import { StaffService } from './staff.service.js';

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return 'ok';
  } catch (e: any) {
    return `${e.getStatus?.()} ${e.response?.code}`;
  }
}

/** Xodimlar jadvali xotirada: count {isActive:true} haqiqatan sanaydi, qulf so'rovi yoziladi. */
function staffDb(rows: Array<{ id: string; isActive: boolean }>) {
  const calls: string[] = [];
  const staff = rows.map((r) => ({
    dealershipId: 'd-1',
    name: 'X',
    phone: `+99890000${r.id.padStart(4, '0')}`,
    position: '',
    lastLoginAt: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    ...r,
  }));
  const prisma: any = {
    dealership: { findUnique: vi.fn(async () => null) },
    staff: {
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(
        async ({ where }: any) =>
          staff.find((s) => s.id === where.id && (!where.dealershipId || s.dealershipId === where.dealershipId)) ?? null,
      ),
      count: vi.fn(async ({ where }: any) => {
        calls.push(`count:${JSON.stringify(where)}`);
        return staff.filter(
          (s) => s.dealershipId === where.dealershipId && (where.isActive === undefined || s.isActive === where.isActive),
        ).length;
      }),
      create: vi.fn(async ({ data }: any) => {
        calls.push('create');
        const s = { id: `n${staff.length}`, isActive: true, lastLoginAt: null, createdAt: new Date(), ...data };
        staff.push(s);
        return s;
      }),
      delete: vi.fn(async ({ where }: any) => {
        calls.push('delete');
        const i = staff.findIndex((x) => x.id === where.id);
        return staff.splice(i, 1)[0];
      }),
      update: vi.fn(async ({ where, data }: any) => {
        calls.push('update');
        const s = staff.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
    },
    refreshToken: { updateMany: vi.fn() },
    deviceToken: { deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $queryRaw: vi.fn(async (sql: TemplateStringsArray) => {
      calls.push(`lock:${sql.join('?')}`);
      return [{ id: 'd-1' }];
    }),
    $transaction: vi.fn(async (fn: any) => {
      calls.push('tx');
      return fn(prisma);
    }),
  };
  return { svc: new StaffService(prisma), prisma, staff, calls };
}

const rowsOf = (active: number, blocked: number) => [
  ...Array.from({ length: active }, (_, i) => ({ id: `a${i}`, isActive: true })),
  ...Array.from({ length: blocked }, (_, i) => ({ id: `b${i}`, isActive: false })),
];
const newStaff = (n: number) => ({ name: 'Yangi', phone: `+9989011100${String(n).padStart(2, '0')}`, pin: '1234' });

describe('Xodimlar: qo‘shish cheklanmagan, egasi o‘chira oladi', () => {
  it('50 faol xodim bo‘lsa ham yangisi qo‘shiladi (limit yo‘q, qulf/count yo‘q)', async () => {
    const { svc, staff, calls } = staffDb(rowsOf(50, 3));
    await expect(svc.create('d-1', newStaff(1))).resolves.toMatchObject({ is_active: true });
    expect(staff.filter((s) => s.isActive)).toHaveLength(51);
    expect(calls.some((c) => c.startsWith('lock:') || c.startsWith('count:'))).toBe(false);
  });

  it('blokdan chiqarish ham cheklanmaydi; bloklash — sessiya va qurilmalar o‘chadi', async () => {
    const { svc, prisma } = staffDb(rowsOf(50, 1));
    await expect(svc.update('d-1', 'b0', { is_active: true })).resolves.toMatchObject({ is_active: true });

    await svc.update('d-1', 'a0', { is_active: false });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled();
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({ where: { staffId: 'a0' } });
  });

  it('ism/lavozimni tahrirlash', async () => {
    const { svc } = staffDb(rowsOf(2, 0));
    await expect(svc.update('d-1', 'a1', { name: 'Boshqa', position: 'Menejer' })).resolves.toMatchObject({
      name: 'Boshqa',
      position: 'Menejer',
    });
  });

  it('o‘chirish: xodim o‘chadi, AuditLog STAFF_DELETE (ism snapshot) yoziladi', async () => {
    const { svc, staff, prisma } = staffDb(rowsOf(2, 0));
    await expect(svc.remove('d-1', 'a1')).resolves.toEqual({ deleted: true });
    expect(staff.map((s) => s.id)).toEqual(['a0']);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        dealershipId: 'd-1',
        action: 'STAFF_DELETE',
        entityId: 'a1',
        payload: expect.objectContaining({ name: 'X' }),
      }),
    });
  });

  it('o‘chirish: begona salon xodimi yoki yo‘q id → 404 STAFF_NOT_FOUND, hech narsa o‘chmaydi', async () => {
    const { svc, staff, prisma } = staffDb(rowsOf(2, 0));
    expect(await codeOf(svc.remove('d-2', 'a1'))).toBe('404 STAFF_NOT_FOUND');
    expect(await codeOf(svc.remove('d-1', 'yoq'))).toBe('404 STAFF_NOT_FOUND');
    expect(prisma.staff.delete).not.toHaveBeenCalled();
    expect(staff).toHaveLength(2);
  });
});

describe('S-5/P-6: individual tannarx va foyda (backendda)', () => {
  const sale = { price: 12000n };
  it('misol: 10 000 + 300 + 100 + 50 = 10 450; sotuv 12 000 → foyda 1 550', () => {
    expect(carCostFields({ total: 10450, purchase: 10000 }, 'SOLD', sale)).toEqual({
      purchase_price: 10000,
      expenses_total: 450,
      cost_total: 10450,
      profit: 1550,
    });
  });

  it('sotilmagan mashina — foyda null; olingan narxi noma’lum — foyda null; zarar manfiy', () => {
    expect(carCostFields({ total: 10450, purchase: 10000 }, 'STOCK', null).profit).toBeNull();
    expect(carCostFields({ total: 450, purchase: 0 }, 'SOLD', sale).profit).toBeNull();
    expect(carCostFields(undefined, 'SOLD', sale)).toEqual({
      purchase_price: 0,
      expenses_total: 0,
      cost_total: 0,
      profit: null,
    });
    expect(carCostFields({ total: 13000, purchase: 12500 }, 'SOLD', sale).profit).toBe(-1000);
  });

  it('expenseTotals: bitta groupBy (car_id, title); "Mashina olingan narxi" veb/mobil qoidasi bilan (bo‘shliq, katta-kichik harf)', async () => {
    const groupBy = vi.fn(async () => [
      { carId: 'c1', title: 'Mashina olingan narxi', _sum: { amount: 10000n } },
      { carId: 'c1', title: 'Ta’mir', _sum: { amount: 300n } },
      { carId: 'c1', title: 'Yuvish', _sum: { amount: 150n } },
      { carId: 'c2', title: '  MASHINA OLINGAN NARXI ', _sum: { amount: 5000n } },
      { carId: 'c3', title: 'Ta’mir', _sum: { amount: 70n } },
    ]);
    const map = await expenseTotals({ carExpense: { groupBy } } as any, 'd-1', ['c1', 'c2', 'c3']);
    expect(groupBy).toHaveBeenCalledTimes(1);
    expect((groupBy.mock.calls[0] as any)[0]).toMatchObject({
      by: ['carId', 'title'],
      where: { dealershipId: 'd-1', carId: { in: ['c1', 'c2', 'c3'] } },
    });
    expect(map.get('c1')).toEqual({ total: 10450, purchase: 10000 });
    expect(map.get('c2')).toEqual({ total: 5000, purchase: 5000 });
    expect(map.get('c3')).toEqual({ total: 70, purchase: 0 });
  });
});

describe('S-6/S-7: mashina kartasida kim olgan / kim sotgan', () => {
  const car: any = {
    id: 'c1',
    model: 'Cobalt',
    year: 2022,
    plate: '01A123BC',
    status: 'SOLD',
    price: 0n,
    sellerName: '',
    sellerPhone: '',
    sellerPassport: '',
    sellerPinfl: '',
    sellerPassportPhoto: '',
    sellerPassportPhotoBack: '',
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
    createdByUserId: 's-7',
    createdByName: 'Ali (xodim)',
  };
  const sale: any = {
    id: 'sale-1',
    buyerName: 'Vali',
    buyerPhone: '+998901112233',
    type: 'PLAN',
    price: 12000n,
    saleDate: new Date('2026-11-20T00:00:00Z'),
    status: 'ACTIVE',
    createdByUserId: 'd-1',
    createdByName: 'Salon egasi',
  };

  it('formatCar: created_by, sale.sold_by/status/type, tannarx va foyda', () => {
    const out: any = formatCar(car, 5, sale, { total: 10450, purchase: 10000 });
    expect(out.created_by).toEqual({ id: 's-7', name: 'Ali (xodim)' });
    expect(out.sale).toMatchObject({
      buyer_name: 'Vali',
      type: 'plan',
      price: 12000,
      sale_date: '2026-11-20',
      status: 'active',
      sold_by: { id: 'd-1', name: 'Salon egasi' },
    });
    expect(out).toMatchObject({ total_expenses: 10450, purchase_price: 10000, cost_total: 10450, profit: 1550 });
  });

  it('eski mashina/sotuv (created_by null) — null, xato yo‘q', () => {
    const out: any = formatCar(
      { ...car, createdByUserId: null, createdByName: null, status: 'STOCK' },
      0,
      null,
    );
    expect(out.created_by).toBeNull();
    expect(out.sale).toBeNull();
    expect(out.profit).toBeNull();
    const legacy: any = formatCar(car, 0, { ...sale, createdByUserId: null, createdByName: null });
    expect(legacy.sale.sold_by).toBeNull();
  });

  function carsSetup(existing: any = null) {
    const audit: any[] = [];
    const tx: any = {
      car: {
        create: vi.fn(async ({ data }: any) => ({ ...car, ...data, id: 'new-car', status: 'STOCK' })),
        update: vi.fn(async ({ data }: any) => ({ ...existing, ...data, sales: [] })),
      },
      auditLog: { create: vi.fn(async ({ data }: any) => audit.push(data)) },
    };
    const prisma: any = {
      car: { findFirst: vi.fn(async () => existing) },
      carExpense: { groupBy: vi.fn(async () => []) },
      $transaction: vi.fn(async (fn: any) => fn(tx)),
    };
    return { svc: new CarsService(prisma, {} as any), tx, audit };
  }

  it('createCar: kim qo‘shgani auth’dagi actor’dan (body’da ism yo‘q), CAR_CREATE audit — pasport/PINFL/telefon yo‘q', async () => {
    const { svc, tx, audit } = carsSetup();
    const res: any = await svc.createCar(
      'd-1',
      {
        model: 'Malibu',
        year: 2021,
        plate: '01B777BB',
        price: 0,
        seller_name: 'Sotuvchi',
        seller_phone: '+998901234567',
        seller_passport: 'AA1234567',
        seller_pinfl: '12345678901234',
        created_by_name: 'Soxta ism',
      } as any,
      { userId: 's-7', name: 'Ali (xodim)' },
    );
    const data = tx.car.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ createdByUserId: 's-7', createdByName: 'Ali (xodim)' });
    expect(res.created_by).toEqual({ id: 's-7', name: 'Ali (xodim)' });
    expect(audit[0]).toMatchObject({
      action: 'CAR_CREATE',
      entity: 'car',
      entityId: 'new-car',
      dealershipId: 'd-1',
      payload: { by: { id: 's-7', name: 'Ali (xodim)' }, model: 'Malibu', plate: '01B777BB' },
    });
    const logged = JSON.stringify(audit[0].payload);
    expect(logged).not.toMatch(/AA1234567|12345678901234|\+998901234567|Sotuvchi|Soxta/);
  });

  it('updateCar: CAR_UPDATE auditda o‘zgarish (model/narx) va sotuvchi maydonlari NOMI — qiymati emas', async () => {
    const existing = { ...car, status: 'STOCK', model: 'Cobalt', price: 9000n, sellerPassport: 'AA0000001', sellerPinfl: '' };
    const { svc, audit } = carsSetup(existing);
    await svc.updateCar(
      'd-1',
      'c1',
      { model: 'Cobalt LTZ', price: 9500, seller_passport: 'AB7654321', seller_pinfl: '' } as any,
      { userId: 'd-1', name: 'Ega' },
    );
    expect(audit[0]).toMatchObject({
      action: 'CAR_UPDATE',
      payload: {
        by: { id: 'd-1', name: 'Ega' },
        changes: { model: { from: 'Cobalt', to: 'Cobalt LTZ' }, price: { from: 9000, to: 9500 } },
        seller_fields: ['seller_passport'],
      },
    });
    expect(JSON.stringify(audit[0].payload)).not.toMatch(/AA0000001|AB7654321/);
  });

  it('updateCar: hech narsa o‘zgarmasa audit yozilmaydi', async () => {
    const existing = { ...car, status: 'STOCK' };
    const { svc, audit } = carsSetup(existing);
    await svc.updateCar('d-1', 'c1', { model: 'Cobalt' } as any, { userId: 'd-1', name: 'Ega' });
    expect(audit).toHaveLength(0);
  });
});

describe('S-9: qurilmalar va egaga xos bildirishnomalar', () => {
  it('POST /devices: xodim tokeni → staff_id, egasi → null (faqat auth’dan)', async () => {
    const svc: any = { registerDevice: vi.fn(async () => ({ registered: true })) };
    const ctrl = new DevicesController(svc);
    const dto: any = { token: 't1', platform: 'android' };
    await ctrl.register('d-1', dto, { role: 'STAFF', userId: 's-1' } as any);
    await ctrl.register('d-1', dto, { role: 'OWNER', userId: 'd-1' } as any);
    expect(svc.registerDevice.mock.calls[0][2]).toBe('s-1');
    expect(svc.registerDevice.mock.calls[1][2]).toBeNull();
  });

  it('registerDevice upsert staff_id ni yozadi; getOwnerTokens faqat staff_id IS NULL', async () => {
    const prisma: any = {
      deviceToken: {
        upsert: vi.fn(async ({ create }: any) => create),
        findMany: vi.fn(async () => [{ token: 'owner-t' }]),
      },
    };
    const svc = new DevicesService(prisma);
    await svc.registerDevice('d-1', { token: 't1', platform: 'ios' } as any, 's-1');
    const arg = prisma.deviceToken.upsert.mock.calls[0][0];
    expect(arg.create.staffId).toBe('s-1');
    expect(arg.update.staffId).toBe('s-1');
    expect(await svc.getOwnerTokens('d-1')).toEqual(['owner-t']);
    expect(prisma.deviceToken.findMany.mock.calls[0][0].where).toEqual({ dealershipId: 'd-1', staffId: null });
  });

  function notifSetup() {
    const prisma: any = {
      notification: {
        findMany: vi.fn(async () => []),
        count: vi.fn(async () => 0),
        findFirst: vi.fn(async () => null),
        updateMany: vi.fn(async () => ({ count: 0 })),
        create: vi.fn(async ({ data }: any) => data),
      },
    };
    const devices: any = {
      getDealershipTokens: vi.fn(async () => ['owner-t', 'staff-t']),
      getOwnerTokens: vi.fn(async () => ['owner-t']),
      removeInvalidTokens: vi.fn(),
    };
    const firebase: any = { sendMulticast: vi.fn(async () => []) };
    return { svc: new NotificationsService(prisma, firebase, devices, {} as any), prisma, devices, firebase };
  }

  it('login bloki ogohlantirishi — push faqat egasining qurilmalariga', async () => {
    const { svc, devices, firebase } = notifSetup();
    await svc.notifyLoginLocked({
      dealershipId: 'd-1',
      who: { kind: 'staff', name: 'Ali' },
      phone: '+998901112233',
      lockedUntil: new Date(Date.now() + 60000),
      now: Date.now(),
    } as any);
    expect(devices.getOwnerTokens).toHaveBeenCalledWith('d-1');
    expect(devices.getDealershipTokens).not.toHaveBeenCalled();
    expect(firebase.sendMulticast.mock.calls[0][0]).toEqual(['owner-t']);
  });

  it('xodim: ro‘yxat, son, o‘qish va read-all egaga xos turlarsiz; egasi — cheklovsiz', async () => {
    const { svc, prisma } = notifSetup();
    const hidden = { type: { notIn: OWNER_ONLY_NOTIFICATION_TYPES } };
    await svc.getNotifications('d-1', {}, true);
    expect(prisma.notification.findMany.mock.calls[0][0].where).toEqual({ dealershipId: 'd-1', ...hidden });
    expect(prisma.notification.count.mock.calls[0][0].where).toEqual({ dealershipId: 'd-1', ...hidden });
    await svc.getUnreadCount('d-1', true);
    expect(prisma.notification.count.mock.calls.at(-1)[0].where).toEqual({ dealershipId: 'd-1', readAt: null, ...hidden });
    expect(await codeOf(svc.markAsRead('d-1', 'n1', true))).toBe('404 NOTIFICATION_NOT_FOUND');
    expect(prisma.notification.findFirst.mock.calls[0][0].where).toEqual({ id: 'n1', dealershipId: 'd-1', ...hidden });
    await svc.markAllAsRead('d-1', true);
    expect(prisma.notification.updateMany.mock.calls[0][0].where).toEqual({ dealershipId: 'd-1', readAt: null, ...hidden });

    await svc.getNotifications('d-1', {}, false);
    expect(prisma.notification.findMany.mock.calls[1][0].where).toEqual({ dealershipId: 'd-1' });
    await svc.markAllAsRead('d-1');
    expect(prisma.notification.updateMany.mock.calls[1][0].where).toEqual({ dealershipId: 'd-1', readAt: null });
  });
});
