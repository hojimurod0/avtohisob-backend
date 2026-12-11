import { describe, expect, it, vi } from 'vitest';
import {
  NotificationsService,
  OWNER_ONLY_NOTIFICATION_TYPES,
} from './notifications.service.js';
import {
  subscriptionReminderKey,
  subscriptionReminderText,
} from './notifications-subscription.js';

// 15.12.2026 23:59:59.999 Toshkent
const PAID_UNTIL = new Date('2026-12-15T18:59:59.999Z');
/** Toshkentda `ymd` kuni tushlik payti. */
const at = (ymd: string) => new Date(`${ymd}T07:00:00Z`);

function setup(opts: { createFails?: (data: any) => unknown } = {}) {
  const store = new Map<string, any>();
  const prisma: any = {
    notification: {
      findUnique: vi.fn(async ({ where }: any) => store.get(where.dedupeKey) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const err = opts.createFails?.(data);
        if (err) throw err;
        if (data.dedupeKey && store.has(data.dedupeKey)) {
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        }
        if (data.dedupeKey) store.set(data.dedupeKey, data);
        return data;
      }),
    },
    dealership: { findMany: vi.fn(async () => []) },
  };
  const devices: any = {
    getOwnerTokens: vi.fn(async () => ['owner-t']),
    getDealershipTokens: vi.fn(async () => ['owner-t', 'staff-t']),
    removeInvalidTokens: vi.fn(),
  };
  const firebase: any = { sendMulticast: vi.fn(async () => []) };
  const svc = new NotificationsService(prisma, firebase, devices, {} as any);
  return { svc, prisma, devices, firebase, store };
}

describe('obuna tugashi ogohlantirishi', () => {
  it('7, 3, 1 va 0 kun qolganda yuboriladi; boshqa kunlarda — yo‘q', async () => {
    const sent: Record<string, string> = {};
    for (const ymd of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']) {
      const { svc, store } = setup();
      const n = await svc.processSubscriptionReminder('d-1', PAID_UNTIL, at(ymd));
      if (n) sent[ymd] = String((store.values().next().value as any).data.days_left);
    }
    expect(sent).toEqual({
      '2026-12-08': '7',
      '2026-12-12': '3',
      '2026-12-14': '1',
      '2026-12-15': '0',
    });
  });

  it('matn: kun soni, sana; oxirgi kuni "bugun"', () => {
    expect(subscriptionReminderText(3, PAID_UNTIL).body).toBe(
      'Obunangiz 3 kundan keyin (15.12.2026) tugaydi. Uzaytirish uchun administrator bilan bogʻlaning.',
    );
    expect(subscriptionReminderText(1, PAID_UNTIL).body).toContain('ertaga (15.12.2026)');
    expect(subscriptionReminderText(0, PAID_UNTIL).body).toContain('bugun (15.12.2026)');
  });

  it('push faqat egasining qurilmalariga; yozuv owner-only tur bilan', async () => {
    const { svc, devices, firebase, prisma } = setup();
    await svc.processSubscriptionReminder('d-1', PAID_UNTIL, at('2026-12-12'));
    expect(devices.getOwnerTokens).toHaveBeenCalledWith('d-1');
    expect(devices.getDealershipTokens).not.toHaveBeenCalled();
    expect(firebase.sendMulticast.mock.calls[0][0]).toEqual(['owner-t']);
    const data = prisma.notification.create.mock.calls[0][0].data;
    expect(data.type).toBe('subscription_expiring');
    expect(OWNER_ONLY_NOTIFICATION_TYPES).toContain(data.type); // xodim ro'yxatida ko'rinmaydi
    expect(data.dedupeKey).toBe(subscriptionReminderKey('d-1', PAID_UNTIL, 3));
  });

  it('dedupe: bir chegara bir marta (cron har 5 daqiqada)', async () => {
    const { svc, firebase, prisma } = setup();
    expect(await svc.processSubscriptionReminder('d-1', PAID_UNTIL, at('2026-12-12'))).not.toBeNull();
    expect(await svc.processSubscriptionReminder('d-1', PAID_UNTIL, at('2026-12-12'))).toBeNull();
    expect(firebase.sendMulticast).toHaveBeenCalledTimes(1);
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
  });

  it('tugagan obunaga yuborilmaydi', async () => {
    const { svc, firebase } = setup();
    expect(await svc.processSubscriptionReminder('d-1', PAID_UNTIL, new Date('2026-12-16T01:00:00Z'))).toBeNull();
    expect(firebase.sendMulticast).not.toHaveBeenCalled();
  });
});

describe('handleDailyReminders: O-5', () => {
  function jobSetup(dealers: any[]) {
    const s = setup();
    s.prisma.dealership.findMany = vi.fn(async () => dealers);
    const daily = vi.fn(async (_id: string): Promise<void> => undefined);
    (s.svc as any).processDealershipReminders = daily;
    return { ...s, daily };
  }
  const dealer = (id: string, over: any = {}) => ({
    id,
    reminderEnabled: true,
    reminderTime: '00:00',
    paidUntil: null,
    ...over,
  });

  it('bitta salon xatosi qolganlarini to‘xtatmaydi', async () => {
    const { svc, daily } = jobSetup([dealer('a'), dealer('b'), dealer('c')]);
    daily.mockImplementation(async (id: string) => {
      if (id === 'b') throw new Error('baza xatosi');
    });
    await svc.handleDailyReminders();
    expect(daily.mock.calls.map((c: any[]) => c[0])).toEqual(['a', 'b', 'c']);
  });

  it('xatolik bo‘lgan salon keyingi ishga tushishda qayta uriniladi, muvaffaqiyatlilar — yo‘q', async () => {
    const { svc, daily } = jobSetup([dealer('a'), dealer('b')]);
    let fail = true;
    daily.mockImplementation(async (id: string) => {
      if (id === 'b' && fail) throw new Error('x');
    });
    await svc.handleDailyReminders();
    fail = false;
    await svc.handleDailyReminders();
    expect(daily.mock.calls.map((c: any[]) => c[0])).toEqual(['a', 'b', 'b']);
  });

  it('obuna ogohlantirishi xatosi kunlik eslatmani to‘xtatmaydi', async () => {
    const { svc, daily } = jobSetup([dealer('a', { paidUntil: new Date(Date.now() + 86400000 * 30) })]);
    (svc as any).processSubscriptionReminder = vi.fn(async () => {
      throw new Error('x');
    });
    await svc.handleDailyReminders();
    expect(daily).toHaveBeenCalledTimes(1);
  });

  it('kunlik eslatmasi o‘chiq salonga baribir obuna ogohlantirishi tekshiriladi', async () => {
    const { svc, daily } = jobSetup([dealer('a', { reminderEnabled: false, paidUntil: PAID_UNTIL })]);
    const sub = vi.fn(async () => null);
    (svc as any).processSubscriptionReminder = sub;
    await svc.handleDailyReminders();
    expect(sub).toHaveBeenCalledTimes(1);
    expect(daily).not.toHaveBeenCalled();
  });

  it('faol bo‘lmagan/bloklangan/muddati o‘tgan salonlar so‘rovda chiqarib tashlanadi', async () => {
    const { svc, prisma } = jobSetup([]);
    await svc.handleDailyReminders();
    const where = prisma.dealership.findMany.mock.calls[0][0].where;
    expect(where.isActive).toBe(true);
    expect(where.status).toBe('ACTIVE');
    expect(where.OR[0]).toEqual({ paidUntil: null });
    expect(where.OR[1].paidUntil.gt).toBeInstanceOf(Date);
  });
});

describe('sendAndSaveNotification: avval yozuv, keyin push (O-5)', () => {
  it('yozuv yiqilsa push yuborilmaydi', async () => {
    const { svc, firebase } = setup({ createFails: () => new Error('db down') });
    await expect(svc.processSubscriptionReminder('d-1', PAID_UNTIL, at('2026-12-12'))).rejects.toThrow('db down');
    expect(firebase.sendMulticast).not.toHaveBeenCalled();
  });

  it('push xatosi yozuvni bekor qilmaydi va tashqariga chiqmaydi (qayta push bo‘lmaydi)', async () => {
    const { svc, firebase, store } = setup();
    firebase.sendMulticast.mockRejectedValueOnce(new Error('fcm'));
    expect(await svc.processSubscriptionReminder('d-1', PAID_UNTIL, at('2026-12-12'))).not.toBeNull();
    expect(store.size).toBe(1);
    expect(await svc.processSubscriptionReminder('d-1', PAID_UNTIL, at('2026-12-12'))).toBeNull();
    expect(firebase.sendMulticast).toHaveBeenCalledTimes(1);
  });

  it('parallel ishga tushish (P2002): ikkinchisi push yubormaydi', async () => {
    const { svc, firebase, prisma } = setup();
    prisma.notification.findUnique.mockResolvedValue(null); // ikkalasi ham "yo'q" deb ko'radi
    const [a, b] = await Promise.all([
      svc.processSubscriptionReminder('d-1', PAID_UNTIL, at('2026-12-12')),
      svc.processSubscriptionReminder('d-1', PAID_UNTIL, at('2026-12-12')),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(firebase.sendMulticast).toHaveBeenCalledTimes(1);
  });
});
