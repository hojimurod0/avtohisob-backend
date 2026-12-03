import { Injectable, NotFoundException } from '@nestjs/common';
import type { Overhead } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateOverheadDto } from './dto/create-overhead.dto.js';
import {
  formatDateString,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';

@Injectable()
export class OverheadsService {
  constructor(private readonly prisma: PrismaService) {}

  private format(o: Overhead) {
    return {
      id: o.id,
      date: formatDateString(o.date),
      category: o.category,
      note: o.note || '',
      amount: Number(o.amount),
      created_at: o.createdAt,
    };
  }

  async list(dealershipId: string) {
    const rows = await this.prisma.overhead.findMany({
      where: { dealershipId },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((o) => this.format(o));
  }

  async create(dealershipId: string, dto: CreateOverheadDto) {
    const row = await this.prisma.overhead.create({
      data: {
        dealershipId,
        date: parseDateString(dto.date),
        category: dto.category.trim(),
        note: (dto.note ?? '').trim(),
        amount: BigInt(dto.amount),
      },
    });
    return this.format(row);
  }

  async remove(dealershipId: string, id: string) {
    const row = await this.prisma.overhead.findFirst({
      where: { id, dealershipId },
    });
    if (!row) {
      throw new NotFoundException({
        code: 'OVERHEAD_NOT_FOUND',
        message: 'Xarajat topilmadi',
      });
    }
    await this.prisma.overhead.delete({ where: { id } });
    return { message: 'Xarajat o‘chirildi' };
  }
}
