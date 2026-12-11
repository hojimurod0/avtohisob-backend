import { describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { CarsService } from './cars.service.js';

const stockCar = {
  id: 'car-1',
  dealershipId: 'd-1',
  status: 'STOCK',
  model: 'Cobalt',
  plate: '01A123BC',
};

function setup(
  salesCount: number,
  car: object | null = stockCar,
  gallery: { id: string }[] = [],
) {
  const tx = {
    car: { update: vi.fn(), delete: vi.fn() },
    carPhoto: { deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  const prisma: any = {
    car: { findFirst: vi.fn().mockResolvedValue(car) },
    sale: { count: vi.fn().mockResolvedValue(salesCount) },
    carPhoto: { findMany: vi.fn().mockResolvedValue(gallery) },
    $transaction: vi.fn(async (cb: any) => cb(tx)),
  };
  const storage: any = { remove: vi.fn() };
  return { service: new CarsService(prisma, storage), tx, storage };
}

describe('CarsService.deleteCar', () => {
  it('hech qachon sotilmagan mashina bazadan butunlay o‘chiriladi (rasmlari bilan)', async () => {
    const { service, tx, storage } = setup(0);
    await service.deleteCar('d-1', 'car-1');
    expect(tx.car.delete).toHaveBeenCalledWith({ where: { id: 'car-1' } });
    expect(tx.car.update).not.toHaveBeenCalled();
    expect(storage.remove).toHaveBeenCalled();
  });

  it('bekor qilingan sotuvi bor mashina faqat yashiriladi — shartnoma va to‘lovlar tarixi qoladi', async () => {
    const { service, tx, storage } = setup(1);
    await service.deleteCar('d-1', 'car-1');
    expect(tx.car.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'car-1' },
        data: { deletedAt: expect.any(Date) },
      }),
    );
    expect(tx.car.delete).not.toHaveBeenCalled();
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('mashina o‘chirilganda uning rasmlari (fayllari) ham o‘chiriladi', async () => {
    const { service, tx, storage } = setup(1, stockCar, [{ id: 'p1' }, { id: 'p2' }]);
    await service.deleteCar('d-1', 'car-1');
    expect(tx.carPhoto.deleteMany).toHaveBeenCalledWith({
      where: { carId: 'car-1', dealershipId: 'd-1' },
    });
    expect(storage.remove).toHaveBeenCalledWith('d-1', 'car-photo-p1');
    expect(storage.remove).toHaveBeenCalledWith('d-1', 'car-photo-p2');
  });

  it('sotilgan mashinani o‘chirib bo‘lmaydi', async () => {
    const { service } = setup(1, { ...stockCar, status: 'SOLD' });
    await expect(service.deleteCar('d-1', 'car-1')).rejects.toThrow(
      ConflictException,
    );
  });
});

describe('CarsService xarajatlar (tannarx)', () => {
  function expenseSetup() {
    const created: any[] = [];
    const prisma: any = {
      car: { findFirst: vi.fn().mockResolvedValue(stockCar) },
      carExpense: {
        create: vi.fn(async ({ data }: any) => {
          const row = { id: 'e-1', createdAt: new Date(), ...data };
          created.push(row);
          return row;
        }),
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn(),
        delete: vi.fn(),
        groupBy: vi.fn().mockResolvedValue([{ carId: 'car-1', _sum: { amount: 350n } }]),
      },
      auditLog: { create: vi.fn() },
    };
    prisma.$transaction = vi.fn(async (cb: any) => cb(prisma));
    return { service: new CarsService(prisma, {} as any), prisma, created };
  }

  it('xarajat qo‘shiladi va sana/summa to‘g‘ri qaytadi', async () => {
    const { service, prisma } = expenseSetup();
    const res = await service.addExpense('d-1', 'car-1', {
      date: '2026-11-09',
      title: ' Mashina olingan narxi ',
      amount: 6000,
    });
    expect(prisma.carExpense.create).toHaveBeenCalled();
    expect(res).toMatchObject({ car_id: 'car-1', date: '2026-11-09', title: 'Mashina olingan narxi', amount: 6000 });
  });

  it('O-4: kim qo‘shgani yoziladi va auditga tushadi', async () => {
    const { service, prisma } = expenseSetup();
    await service.addExpense(
      'd-1',
      'car-1',
      { date: '2026-11-09', title: 'Ta’mir', amount: 100 },
      { userId: 'u-1', name: 'Xodim' } as any,
    );
    expect(prisma.carExpense.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ createdByUserId: 'u-1', createdByName: 'Xodim' }),
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'car.expense.add', entity: 'car_expense' }),
    });
  });

  it('O-4: olingan narx ikkinchi marta qo‘shilsa 409, boshqa xarajat o‘tadi', async () => {
    const { service, prisma } = expenseSetup();
    prisma.carExpense.findFirst.mockResolvedValue({ id: 'old' });
    await expect(
      service.addExpense('d-1', 'car-1', { date: '2026-11-09', title: 'mashina olingan narxi', amount: 9000 }),
    ).rejects.toThrow(ConflictException);
    expect(prisma.carExpense.create).not.toHaveBeenCalled();
    await service.addExpense('d-1', 'car-1', { date: '2026-11-09', title: 'Ta’mir', amount: 50 });
    expect(prisma.carExpense.create).toHaveBeenCalledTimes(1);
  });

  it('O-4: xarajat o‘chirilganda audit yoziladi', async () => {
    const { service, prisma } = expenseSetup();
    prisma.carExpense.findFirst.mockResolvedValue({ id: 'e-1', carId: 'car-1', title: 'Ta’mir', amount: 5n, createdByName: 'Xodim' });
    await service.deleteExpense('d-1', 'e-1', { userId: 'o-1', name: 'Ega' } as any);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'car.expense.delete' }),
    });
  });

  it('mashinalar ro‘yxatida jami xarajat (total_expenses) bor', async () => {
    const { service, prisma } = expenseSetup();
    prisma.car.findMany = vi.fn().mockResolvedValue([{ ...stockCar, createdAt: new Date(), updatedAt: new Date(), price: 0n, year: 2023, sales: [] }]);
    prisma.car.count = vi.fn().mockResolvedValue(1);
    const res: any = await service.getCars('d-1', {} as any);
    expect(res.data[0].total_expenses).toBe(350);
  });

  it('boshqa dilerlikning xarajatini o‘chirib bo‘lmaydi', async () => {
    const { service, prisma } = expenseSetup();
    prisma.carExpense.findFirst.mockResolvedValue(null);
    await expect(service.deleteExpense('d-1', 'x')).rejects.toThrow();
  });
});

describe('CarsService.getExpensesForCars (A6: bitta so‘rovda ko‘p mashina)', () => {
  function bulkSetup() {
    const row = (id: string, carId: string) => ({
      id,
      carId,
      dealershipId: 'd-1',
      date: new Date('2026-11-09T00:00:00Z'),
      title: 'Ta’mir',
      amount: 250n,
      createdAt: new Date(),
    });
    const prisma: any = {
      carExpense: { findMany: vi.fn().mockResolvedValue([row('e-1', 'car-1'), row('e-2', 'car-2')]) },
    };
    return { service: new CarsService(prisma, {} as any), prisma };
  }

  it('faqat shu diler va o‘chirilmagan mashinalar bo‘yicha, id lar takrorlanmaydi', async () => {
    const { service, prisma } = bulkSetup();
    const res: any[] = await service.getExpensesForCars('d-1', ' car-1, car-2,car-1,, ');
    const where = prisma.carExpense.findMany.mock.calls[0][0].where;
    expect(where).toEqual({
      dealershipId: 'd-1',
      carId: { in: ['car-1', 'car-2'] },
      car: { dealershipId: 'd-1', deletedAt: null },
    });
    expect(res.map((e) => e.car_id)).toEqual(['car-1', 'car-2']);
    expect(res[0]).toMatchObject({ amount: 250, date: '2026-11-09' });
  });

  it('bo‘sh yoki 200 dan ortiq id — 400', async () => {
    const { service, prisma } = bulkSetup();
    await expect(service.getExpensesForCars('d-1', ' , ')).rejects.toThrow('car_ids');
    const many = Array.from({ length: 201 }, (_, i) => `c-${i}`).join(',');
    await expect(service.getExpensesForCars('d-1', many)).rejects.toThrow('200');
    expect(prisma.carExpense.findMany).not.toHaveBeenCalled();
  });
});
