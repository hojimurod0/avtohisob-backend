import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { normalizePhone } from '../../common/helpers/format.helper.js';
import { CreateUserDto } from './dto/create-user.dto.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getUsers(dealershipId: number) {
    const users = await this.prisma.user.findMany({
      where: { dealershipId, isActive: true },
      select: {
        id: true,
        dealershipId: true,
        name: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return users.map((u) => ({
      ...u,
      role: String(u.role).toLowerCase(),
    }));
  }

  async createUser(dealershipId: number, dto: CreateUserDto) {
    const phone = normalizePhone(dto.phone);
    const existing = await this.prisma.user.findUnique({
      where: { phone },
    });

    if (existing) {
      throw new ConflictException({
        code: 'PHONE_ALREADY_EXISTS',
        message: 'Ushbu telefon raqami allaqachon roʻyxatdan oʻtgan',
      });
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const roleValue =
      dto.role?.toUpperCase() === 'OWNER' ? 'OWNER' : 'MANAGER';

    const user = await this.prisma.user.create({
      data: {
        dealershipId,
        name: dto.name,
        phone,
        passwordHash,
        role: roleValue as any,
        isActive: true,
      },
    });

    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: String(user.role).toLowerCase(),
      dealership_id: user.dealershipId,
      created_at: user.createdAt,
    };
  }

  async deleteUser(dealershipId: number, targetUserId: number, currentUserId: number) {
    if (targetUserId === currentUserId) {
      throw new ForbiddenException({
        code: 'CANNOT_DELETE_SELF',
        message: 'Oʻz akkauntingizni oʻchira olmaysiz',
      });
    }

    const user = await this.prisma.user.findFirst({
      where: { id: targetUserId, dealershipId },
    });

    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Xodim topilmadi',
      });
    }

    // Soft deactivate or delete
    await this.prisma.user.update({
      where: { id: targetUserId },
      data: { isActive: false },
    });

    return { message: 'Xodim muvaffaqiyatli oʻchirildi' };
  }
}
