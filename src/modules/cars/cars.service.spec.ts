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
    carExpense: { deleteMany: vi.fn() },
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
