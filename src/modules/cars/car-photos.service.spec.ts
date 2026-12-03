import { describe, expect, it, vi } from 'vitest';
import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CAR_PHOTO_LIMIT, CarPhotosService } from './car-photos.service.js';

const file = { buffer: Buffer.from('x'), mimetype: 'image/jpeg', size: 1 };

function setup({
  car = { id: 'car-1' } as object | null,
  existing = [] as { position: number }[],
  saveThrows = false,
} = {}) {
  const prisma: any = {
    car: { findFirst: vi.fn().mockResolvedValue(car) },
    carPhoto: {
      findMany: vi.fn().mockResolvedValue(existing),
      findFirst: vi.fn(),
      create: vi.fn(async ({ data }: any) => ({ id: 'p-new', createdAt: new Date(), ...data })),
      delete: vi.fn(),
    },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  prisma.$transaction = vi.fn(async (fn: any) => fn(prisma));
  const storage: any = {
    assertValidImage: vi.fn(),
    save: vi.fn(() => {
      if (saveThrows) throw new Error('disk');
    }),
    remove: vi.fn(),
    send: vi.fn(),
  };
  return { service: new CarPhotosService(prisma, storage), prisma, storage };
}

describe('CarPhotosService', () => {
  it('rasm oxiriga qo‘shiladi va manzili qaytadi', async () => {
    const { service, storage, prisma } = setup({ existing: [{ position: 0 }, { position: 1 }] });
    const res = await service.add('d-1', 'car-1', file);
    expect(res).toMatchObject({ id: 'p-new', position: 2, url: '/api/v1/cars/car-1/photos/p-new' });
    expect(storage.save).toHaveBeenCalledWith('d-1', 'car-photo-p-new', 'front', file);
    // X-2(b): limit tekshiruvi mashina qatori qulfi ostida (tranzaksiya ichida)
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(String(prisma.$queryRaw.mock.calls[0][0].join('?'))).toMatch(/FOR UPDATE/);
  });

  it(`${CAR_PHOTO_LIMIT} tadan ortiq rasm qabul qilinmaydi`, async () => {
    const existing = Array.from({ length: CAR_PHOTO_LIMIT }, (_, i) => ({ position: i }));
    const { service, prisma } = setup({ existing });
    await expect(service.add('d-1', 'car-1', file)).rejects.toThrow(UnprocessableEntityException);
    expect(prisma.carPhoto.create).not.toHaveBeenCalled();
  });

  it('boshqa dilerning (yoki yo‘q) mashinasiga rasm qo‘shib bo‘lmaydi', async () => {
    const { service } = setup({ car: null });
    await expect(service.add('d-1', 'car-x', file)).rejects.toThrow(NotFoundException);
  });

  it('fayl yozilmasa bazadagi yozuv ham o‘chiriladi', async () => {
    const { service, prisma } = setup({ saveThrows: true });
    await expect(service.add('d-1', 'car-1', file)).rejects.toThrow('disk');
    expect(prisma.carPhoto.delete).toHaveBeenCalledWith({ where: { id: 'p-new' } });
  });

  it('o‘chirishda yozuv va fayl o‘chadi; topilmasa 404', async () => {
    const { service, prisma, storage } = setup();
    prisma.carPhoto.findFirst.mockResolvedValueOnce({ id: 'p1', carId: 'car-1' });
    await service.remove('d-1', 'car-1', 'p1');
    expect(prisma.carPhoto.delete).toHaveBeenCalledWith({ where: { id: 'p1' } });
    expect(storage.remove).toHaveBeenCalledWith('d-1', 'car-photo-p1', 'both');

    prisma.carPhoto.findFirst.mockResolvedValueOnce(null);
    await expect(service.remove('d-1', 'car-1', 'p9')).rejects.toThrow(NotFoundException);
  });
});
