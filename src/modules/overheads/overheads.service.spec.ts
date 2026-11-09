import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { OverheadsService } from './overheads.service.js';

function setup() {
  const prisma: any = {
    overhead: {
      create: vi.fn(async ({ data }: any) => ({
        id: 'o-1',
        createdAt: new Date(),
        ...data,
      })),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn(),
      delete: vi.fn(),
    },
  };
  return { service: new OverheadsService(prisma), prisma };
}

describe('OverheadsService', () => {
  it('umumiy xarajat qo‘shiladi', async () => {
    const { service } = setup();
    const res = await service.create('d-1', {
      date: '2026-11-05',
      category: ' Ijara ',
      amount: 200,
    });
    expect(res).toMatchObject({
      date: '2026-11-05',
      category: 'Ijara',
      amount: 200,
      note: '',
    });
  });

  it('boshqa dilerlikning xarajatini o‘chirib bo‘lmaydi', async () => {
    const { service, prisma } = setup();
    prisma.overhead.findFirst.mockResolvedValue(null);
    await expect(service.remove('d-1', 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.overhead.delete).not.toHaveBeenCalled();
  });
});
