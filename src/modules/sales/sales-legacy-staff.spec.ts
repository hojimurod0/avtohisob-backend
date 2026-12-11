import { describe, expect, it, vi } from 'vitest';
import { SalesController } from './sales.controller.js';
import type { CreateSaleDto } from './dto/create-sale.dto.js';

/** M-3 (BL-04): xodim oddiy POST /sales orqali sotuvni "avvalgi" deb yashira olmaydi. */
const staffUser = {
  role: 'STAFF',
  userId: 's-1',
  name: 'Xodim Vali',
  dealershipId: 'd-1',
  isStaff: true,
} as any;
const ownerUser = {
  role: 'OWNER',
  userId: 'd-1',
  name: 'Egasi',
  dealershipId: 'd-1',
  isStaff: false,
} as any;

const dto = (extra: Partial<CreateSaleDto> = {}) =>
  ({
    car_id: 'c-1',
    buyer_name: 'Ali Valiyev',
    type: 'cash',
    sale_date: '2026-12-10',
    price: 10000,
    ...extra,
  }) as CreateSaleDto;

function makeController() {
  const createSale = vi.fn().mockResolvedValue({ id: 'sale-1' });
  const controller = new SalesController(
    { createSale } as any,
    {} as any,
  );
  return { controller, createSale };
}

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return 'ok';
  } catch (e: any) {
    return `${e.getStatus?.()} ${e.response?.code}`;
  }
}

describe('M-3: POST /sales is_legacy faqat egasiga', () => {
  it('xodim + is_legacy: true → 403 FORBIDDEN_FOR_STAFF, sotuv yaratilmaydi', async () => {
    const { controller, createSale } = makeController();
    expect(
      await codeOf(
        controller.createSale('d-1', dto({ is_legacy: true }), staffUser),
      ),
    ).toBe('403 FORBIDDEN_FOR_STAFF');
    expect(createSale).not.toHaveBeenCalled();
  });

  it('xodim oddiy sotuv (is_legacy yo‘q yoki false) — o‘tadi, kim kiritgani yoziladi', async () => {
    const { controller, createSale } = makeController();
    await controller.createSale('d-1', dto(), staffUser);
    await controller.createSale('d-1', dto({ is_legacy: false }), staffUser);
    expect(createSale).toHaveBeenCalledTimes(2);
    expect(createSale.mock.calls[0][2]).toEqual({
      userId: 's-1',
      name: 'Xodim Vali',
    });
  });

  it('egasi + is_legacy: true — avvalgidek o‘tadi', async () => {
    const { controller, createSale } = makeController();
    const res = await controller.createSale(
      'd-1',
      dto({ is_legacy: true }),
      ownerUser,
    );
    expect(res).toEqual({ id: 'sale-1' });
    expect(createSale).toHaveBeenCalledWith(
      'd-1',
      expect.objectContaining({ is_legacy: true }),
      { userId: 'd-1', name: 'Egasi' },
    );
  });
});
