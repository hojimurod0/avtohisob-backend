import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Staff } from '@prisma/client';
import bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { phoneAttemptsMap } from '../auth/auth-lockout.js';
import { isCrossPhoneConflict } from '../../common/helpers/staff-access.helper.js';
import type {
  CreateStaffDto,
  ResetStaffPinDto,
  UpdateStaffDto,
} from './dto/staff.dto.js';

const BCRYPT_ROUNDS = 10;

export function formatStaff(s: Staff) {
  return {
    id: s.id,
    name: s.name,
    phone: s.phone,
    position: s.position,
    is_active: s.isActive,
    last_login_at: s.lastLoginAt ? s.lastLoginAt.toISOString() : null,
    created_at: s.createdAt.toISOString(),
  };
}

function phoneTaken() {
  return new ConflictException({
    code: 'PHONE_ALREADY_EXISTS',
    message: 'Bu telefon raqami bilan akkaunt allaqachon bor',
  });
}

/**
 * Salon egasining "Xodimlar" bo'limi: ro'yxat, qo'shish (cheklovsiz), ism/lavozim, bloklash/faollashtirish, PIN tiklash, o'chirish.
 * Barcha amallar faqat shu salon xodimlari ustida (begona id → 404).
 */
@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}

  private async findOwn(dealershipId: string, id: string) {
    const staff = await this.prisma.staff.findFirst({
      where: { id, dealershipId },
    });
    if (!staff) {
      throw new NotFoundException({
        code: 'STAFF_NOT_FOUND',
        message: 'Xodim topilmadi',
      });
    }
    return staff;
  }

  private audit(
    tx: Prisma.TransactionClient,
    dealershipId: string,
    action: string,
    staffId: string,
    payload: Record<string, unknown> = {},
  ) {
    return tx.auditLog.create({
      data: {
        dealershipId,
        action,
        entity: 'staff',
        entityId: staffId,
        payload: payload as Prisma.InputJsonValue,
      },
    });
  }

  /** Xodim sessiyalarini yopish (blok, PIN tiklash). */
  private revokeSessions(tx: Prisma.TransactionClient, staffId: string, at: Date) {
    return tx.refreshToken.updateMany({
      where: { staffId, revokedAt: null },
      data: { revokedAt: at },
    });
  }

  async list(dealershipId: string) {
    const rows = await this.prisma.staff.findMany({
      where: { dealershipId },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map(formatStaff);
  }

  async create(dealershipId: string, dto: CreateStaffDto) {
    const [owner, other] = await Promise.all([
      this.prisma.dealership.findUnique({
        where: { phone: dto.phone },
        select: { id: true },
      }),
      this.prisma.staff.findUnique({
        where: { phone: dto.phone },
        select: { id: true },
      }),
    ]);
    if (owner || other) throw phoneTaken();

    const passwordHash = await bcrypt.hash(dto.pin, BCRYPT_ROUNDS);
    try {
      const staff = await this.prisma.$transaction(async (tx) => {
        const s = await tx.staff.create({
          data: {
            dealershipId,
            name: dto.name,
            phone: dto.phone,
            passwordHash,
            position: dto.position ?? '',
          },
        });
        await this.audit(tx, dealershipId, 'STAFF_CREATE', s.id, {
          name: s.name,
          phone: s.phone,
          position: s.position,
        });
        return s;
      });
      return formatStaff(staff);
    } catch (err) {
      if (
        (err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002') ||
        isCrossPhoneConflict(err)
      ) {
        throw phoneTaken();
      }
      throw err;
    }
  }

  async update(dealershipId: string, id: string, dto: UpdateStaffDto) {
    const current = await this.findOwn(dealershipId, id);
    const data: Prisma.StaffUpdateInput = {};
    const changes: Record<string, { from: unknown; to: unknown }> = {};

    if (dto.name !== undefined && dto.name !== current.name) {
      data.name = dto.name;
      changes.name = { from: current.name, to: dto.name };
    }
    if (dto.position !== undefined && dto.position !== current.position) {
      data.position = dto.position;
      changes.position = { from: current.position, to: dto.position };
    }
    if (dto.is_active !== undefined && dto.is_active !== current.isActive) {
      data.isActive = dto.is_active;
      changes.is_active = { from: current.isActive, to: dto.is_active };
    }
    if (!Object.keys(changes).length) return formatStaff(current);

    const action =
      'is_active' in changes
        ? dto.is_active
          ? 'STAFF_UNBLOCK'
          : 'STAFF_BLOCK'
        : 'STAFF_UPDATE';
    const updated = await this.prisma.$transaction(async (tx) => {
      const s = await tx.staff.update({ where: { id }, data });
      // Bloklanganda: refresh tokenlar bekor, qurilmalari salon push'larini olmaydi (S-9);
      // access token har so'rovda tekshiriladi (401 STAFF_BLOCKED).
      if (dto.is_active === false) {
        await this.revokeSessions(tx, id, new Date());
        await tx.deviceToken.deleteMany({ where: { staffId: id } });
      }
      await this.audit(tx, dealershipId, action, id, { changes });
      return s;
    });
    return formatStaff(updated);
  }

  /** PIN tiklash: eski access tokenlar 401 SESSION_REVOKED, refresh tokenlar bekor, kirish bloki olinadi. */
  async resetPin(dealershipId: string, id: string, dto: ResetStaffPinDto) {
    const staff = await this.findOwn(dealershipId, id);
    const passwordHash = await bcrypt.hash(dto.pin, BCRYPT_ROUNDS);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.staff.update({
        where: { id },
        data: {
          passwordHash,
          passwordChangedAt: now,
          failedAttempts: 0,
          lockedUntil: null,
          lockCount: 0,
        },
      });
      await this.revokeSessions(tx, id, now);
      // Qayta kirganda ilova qurilmani yana ro'yxatdan o'tkazadi.
      await tx.deviceToken.deleteMany({ where: { staffId: id } });
      await this.audit(tx, dealershipId, 'STAFF_RESET_PIN', id);
    });
    this.clearLoginAttempts(staff.phone);
    return { ok: true };
  }

  /**
   * Xodimni o'chirish: sessiyalari va qurilmalari (FK cascade) bilan birga o'chadi, telefon bo'shaydi.
   * Tarix yo'qolmaydi — mashina/sotuv/to'lovlardagi "kim kiritgan" ismi snapshot (FK yo'q).
   */
  async remove(dealershipId: string, id: string) {
    const staff = await this.findOwn(dealershipId, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.staff.delete({ where: { id } });
      await this.audit(tx, dealershipId, 'STAFF_DELETE', id, {
        name: staff.name,
        phone: staff.phone,
        position: staff.position,
      });
    });
    this.clearLoginAttempts(staff.phone);
    return { deleted: true };
  }

  private clearLoginAttempts(phone: string) {
    for (const key of phoneAttemptsMap.keys()) {
      if (key.startsWith(`${phone}|`)) phoneAttemptsMap.delete(key);
    }
  }
}
