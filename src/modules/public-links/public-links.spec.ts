import { describe, expect, it, vi } from 'vitest';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { PublicLinksService } from './public-links.service.js';
import {
  generatePublicToken,
  isWellFormedPublicToken,
} from './public-sale.format.js';

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return 'ok';
  } catch (e: any) {
    return `${e.getStatus?.()} ${e.response?.code}`;
  }
}

const TOKEN = generatePublicToken();

function saleRow(patch: any = {}) {
  return {
    id: 'sale-1',
    dealershipId: 'd-1',
    carId: 'car-1',
    buyerName: 'Alisher Karimov',
    buyerPhone: '+998901112233',
    passportNumber: 'AB1234567',
    passportPinfl: '12345678901234',
    passportPhoto: 'p.jpg',
    type: 'PLAN',
    saleDate: new Date('2026-09-01'),
    price: 12000n,
    downPayment: 3000n,
    actualDownPayment: null,
    months: 3,
    firstDueDate: new Date('2026-10-01'),
    monthlyPayment: 3000n,
    lastPayment: 3000n,
    financed: 9000n,
    status: 'ACTIVE',
    publicToken: TOKEN,
    updatedAt: new Date('2026-09-01T10:00:00Z'),
    car: { model: 'Cobalt', year: 2022 },
    dealership: { name: 'Avto Lux', isActive: true, status: 'ACTIVE', paidUntil: null },
    schedules: [],
    payments: [
      { amount: 3000n, kind: 'DOWN', isVoided: false, date: new Date('2026-09-01'), createdAt: new Date('2026-09-01T10:00:00Z'), voidedAt: null },
      { amount: 3000n, kind: 'INSTALLMENT', isVoided: false, date: new Date('2026-10-01'), createdAt: new Date('2026-10-01T09:00:00Z'), voidedAt: null },
    ],
    ...patch,
  };
}

function makeService(row: any) {
  const prisma: any = {
    sale: {
      findUnique: vi.fn(async ({ where }: any) =>
        row && row.publicToken === where.publicToken ? row : null,
      ),
      findFirst: vi.fn(async () => row),
      updateMany: vi.fn(async ({ data }: any) => {
        if (row) Object.assign(row, data);
        return { count: row ? 1 : 0 };
      }),
    },
  };
  return { svc: new PublicLinksService(prisma, new SaleSummaryService()), prisma };
}

describe('F3: ochiq qarz havolasi', () => {
  it('token: ≥32 belgi, tasodifiy, base64url', () => {
    const a = generatePublicToken();
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(a).not.toBe(generatePublicToken());
    expect(isWellFormedPublicToken(a)).toBe(true);
    expect(isWellFormedPublicToken('abc')).toBe(false);
    expect(isWellFormedPublicToken('../../etc/passwd')).toBe(false);
  });

  it('javob faqat oq ro‘yxatdagi maydonlar: pasport, telefon, familiya, id yo‘q', async () => {
    const { svc } = makeService(saleRow());
    const res: any = await svc.getPublic(TOKEN);
    expect(Object.keys(res).sort()).toEqual(
      [
        'buyer_name', 'car', 'dealership_name', 'down_payment', 'down_payment_left', 'next_due', 'overdue',
        'paid_total', 'price', 'remaining', 'sale_date', 'schedule', 'updated_at',
      ].sort(),
    );
    const json = JSON.stringify(res);
    for (const secret of ['AB1234567', '12345678901234', '+998901112233', 'Karimov', 'p.jpg', 'sale-1', 'd-1']) {
      expect(json).not.toContain(secret);
    }
    expect(res).toMatchObject({
      dealership_name: 'Avto Lux',
      buyer_name: 'Alisher',
      car: { model: 'Cobalt', year: 2022 },
      price: 12000,
      down_payment: 3000,
      paid_total: 6000,
      remaining: 6000,
    });
    expect(res.schedule).toHaveLength(3);
    expect(res.schedule[0]).toEqual(
      expect.objectContaining({ number: 1, amount: 3000, paid: 3000, left: 0, status: 'paid' }),
    );
    expect(res.updated_at).toBe('2026-10-01T09:00:00.000Z');
  });

  it('noma‘lum, noto‘g‘ri shakldagi va bekor qilingan token — 404', async () => {
    const { svc, prisma } = makeService(saleRow());
    expect(await codeOf(svc.getPublic(generatePublicToken()))).toBe('404 PUBLIC_LINK_NOT_FOUND');
    expect(await codeOf(svc.getPublic('short'))).toBe('404 PUBLIC_LINK_NOT_FOUND');
    expect(prisma.sale.findUnique).toHaveBeenCalledTimes(1); // noto‘g‘ri shakl bazaga bormaydi

    await svc.revoke('d-1', 'sale-1');
    expect(await codeOf(svc.getPublic(TOKEN))).toBe('404 PUBLIC_LINK_NOT_FOUND');
  });

  it('bekor qilingan sotuv yoki bloklangan salon — 404', async () => {
    expect(
      await codeOf(makeService(saleRow({ status: 'CANCELLED' })).svc.getPublic(TOKEN)),
    ).toBe('404 PUBLIC_LINK_NOT_FOUND');
    expect(
      await codeOf(
        makeService(
          saleRow({ dealership: { name: 'X', isActive: true, status: 'BLOCKED', paidUntil: null } }),
        ).svc.getPublic(TOKEN),
      ),
    ).toBe('404 PUBLIC_LINK_NOT_FOUND');
  });

  it('yaratish: bor token qaytadi; yo‘q bo‘lsa yangisi; bekor qilingan sotuvga 409', async () => {
    const existing = makeService(saleRow());
    expect((await existing.svc.createOrGet('d-1', 'sale-1')).token).toBe(TOKEN);
    expect(existing.prisma.sale.updateMany).not.toHaveBeenCalled();

    const row = saleRow({ publicToken: null });
    const fresh = makeService(row);
    const link = await fresh.svc.createOrGet('d-1', 'sale-1');
    expect(isWellFormedPublicToken(link.token)).toBe(true);
    expect(link.token).not.toBe(TOKEN);

    expect(
      await codeOf(makeService(saleRow({ status: 'CANCELLED' })).svc.createOrGet('d-1', 'sale-1')),
    ).toBe('409 SALE_CANCELLED');
    expect(await codeOf(makeService(null).svc.createOrGet('d-1', 'x'))).toBe('404 SALE_NOT_FOUND');
  });
});
