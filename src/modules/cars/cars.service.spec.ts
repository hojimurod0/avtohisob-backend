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

function setup(salesCount: number, car: object | null = stockCar) {
  const tx = {
    car: { update: vi.fn(), delete: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  const prisma: any = {
    car: { findFirst: vi.fn().mockResolvedValue(car) },
    sale: { count: vi.fn().mockResolvedValue(salesCount) },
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
    };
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
