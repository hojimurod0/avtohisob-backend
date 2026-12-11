import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Dealership } from '@prisma/client';
import bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  clearPhoneAttempts,
  MAX_FAILED_ATTEMPTS_PER_PHONE,
} from '../auth/auth-lockout.js';
import { isCrossPhoneConflict } from '../../common/helpers/staff-access.helper.js';
import {
  endOfTashkentDay,
  isValidYmd,
  resolveSubscription,
  type ResolvedSubscription,
  tashkentYmd,
} from './admin-dates.js';
import { diskFreeBytes, uploadBytes } from './admin-storage.js';
import type {
  AdminCreateDealershipDto,
  AdminExtendSubscriptionDto,
  AdminListDealershipsDto,
  AdminStatusFilter,
  AdminUpdateDealershipDto,
} from './dto/admin.dto.js';

export interface AdminActor {
  login: string;
  ip: string;
}

const BCRYPT_ROUNDS = 10;

type DealershipRow = Dealership & {
  _count?: { cars: number; sales: number; staff?: number };
};

const COUNTS = {
  _count: {
    select: {
      cars: { where: { deletedAt: null } },
      sales: { where: { status: { not: 'CANCELLED' as const } } },
      staff: true,
    },
  },
};

function notFound() {
  return new NotFoundException({
    code: 'DEALERSHIP_NOT_FOUND',
    message: 'Avtosalon topilmadi',
  });
}

function phoneTaken() {
  return new ConflictException({
    code: 'PHONE_ALREADY_EXISTS',
    message: 'Bu telefon raqami bilan akkaunt allaqachon bor',
  });
}

function validationError(message: string) {
  return new BadRequestException({ code: 'VALIDATION_ERROR', message: [message] });
}

/** DTO'dagi muddat maydonlaridan (months | days | until) yakuniy obuna; xato — 400 VALIDATION_ERROR. */
function resolveTerm(
  dto: { months?: number; days?: number; until?: string },
  before: Date | null,
  now: Date,
): ResolvedSubscription {
  try {
    return resolveSubscription(dto, before, now);
  } catch (e) {
    throw validationError((e as Error).message);
  }
}

/** Saqlanadigan obuna ustunlari. */
function subscriptionData(r: ResolvedSubscription, price: number, now: Date) {
  return {
    paidUntil: r.paidUntil,
    subscriptionKind: r.kind,
    subscriptionMonths: r.months,
    subscriptionDays: r.days,
    subscriptionUntil: r.until,
    subscriptionPrice: price,
    subscriptionAt: now,
  };
}

/** Audit uchun obuna tavsifi. */
function subscriptionAudit(r: ResolvedSubscription, price: number) {
  return { kind: r.kind, months: r.months, days: r.days, until: r.until, price };
}

/** Holat filtri: bloklangan, obunasi tugagan (faol, lekin muddati o'tgan), faol. */
export function statusWhere(
  status: AdminStatusFilter | undefined,
  now: Date,
): Prisma.DealershipWhereInput {
  switch (status) {
    case 'blocked':
      return { status: 'BLOCKED' };
    case 'expired':
      return { status: 'ACTIVE', paidUntil: { lt: now } };
    case 'active':
      return {
        status: 'ACTIVE',
        OR: [{ paidUntil: null }, { paidUntil: { gte: now } }],
      };
    default:
      return {};
  }
}

/**
 * Egasining kirish bloki (raqam bo'yicha, barcha IP'lardan — xato PIN'lar): `locked_until` faqat blok hozir
 * amalda bo'lsa. Blok tugagach bazada o'tgan vaqt va chegaradagi hisob qoladi (24 soatlik "unutish" uchun),
 * lekin keyingi urinish hisobni 1 dan boshlaydi — shuning uchun bunday holatda `failed_attempts` 0.
 */
export function loginLockState(
  d: { failedAttempts?: number | null; lockedUntil?: Date | null },
  now: number,
) {
  const until = d.lockedUntil ? d.lockedUntil.getTime() : null;
  const failed = d.failedAttempts ?? 0;
  const windowOver =
    until !== null && until <= now && failed >= MAX_FAILED_ATTEMPTS_PER_PHONE;
  return {
    locked_until: until !== null && until > now ? d.lockedUntil!.toISOString() : null,
    failed_attempts: windowOver ? 0 : failed,
  };
}

/** Qidiruv: salon nomi, egasi ismi yoki telefon raqami (kamida 3 ta raqam). */
function searchWhere(search: string | undefined): Prisma.DealershipWhereInput {
  const q = (search ?? '').trim();
  if (!q) return {};
  const or: Prisma.DealershipWhereInput[] = [
    { name: { contains: q, mode: 'insensitive' } },
    { ownerName: { contains: q, mode: 'insensitive' } },
  ];
  const digits = q.replace(/\D/g, '');
  if (digits.length >= 3) or.push({ phone: { contains: digits } });
  return { OR: or };
}

/**
 * Server egasining admin paneli: avtosalonlar (har biriga bitta egasi akkaunti — telefon + PIN),
 * blok, obuna muddati, PIN tiklash, kirish blokini olish va umumiy statistika.
 */
@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  private async toItem(d: DealershipRow) {
    return {
      id: d.id,
      dealership_name: d.name,
      owner_name: d.ownerName ?? '',
      phone: d.phone,
      status: d.status === 'BLOCKED' ? 'blocked' : 'active',
      paid_until: d.paidUntil ? tashkentYmd(d.paidUntil) : null,
      created_at: d.createdAt.toISOString(),
      last_login_at: d.lastLoginAt ? d.lastLoginAt.toISOString() : null,
      // Kirish bloki (xato PIN'lar): `locked_until` (ISO) faqat hozir bloklangan bo'lsa, aks holda null.
      ...loginLockState(d, Date.now()),
      // A-1: oxirgi obuna (ochish yoki uzaytirish) — oylar, narx ($), qachon. Eski salonlarda null.
      subscription_months: d.subscriptionMonths ?? null,
      // Tur: 'trial' (sinov, kunlar) | 'months' | 'manual' (qo'lda sana); eski salon — oylar bo'lsa 'months', aks holda null.
      subscription_kind: d.subscriptionKind ?? (d.subscriptionMonths != null ? 'months' : null),
      subscription_days: d.subscriptionDays ?? null,
      subscription_until: d.subscriptionUntil ?? null,
      subscription_price: d.subscriptionPrice ?? null,
      subscription_at: d.subscriptionAt ? d.subscriptionAt.toISOString() : null,
      cars_count: d._count?.cars ?? 0,
      sales_count: d._count?.sales ?? 0,
      staff_count: d._count?.staff ?? 0,
      storage_bytes: await uploadBytes(d.id),
    };
  }

  /**
   * P-10: ro'yxat sahifasidagi salonlar uchun mashina/sotuv/xodim soni — faqat shu id lar bo'yicha
   * `GROUP BY` (Prisma `_count` include butun jadvallarni guruhlaydi). 103 salon / 56 000 mashina:
   * 20 talik sahifa 86 → 16 ms. Sanash qoidalari `COUNTS` bilan bir xil.
   */
  private async countsFor(ids: string[]) {
    const result = new Map<string, { cars: number; sales: number; staff: number }>();
    if (!ids.length) return result;
    const [cars, sales, staff] = await Promise.all([
      this.prisma.car.groupBy({
        by: ['dealershipId'],
        where: { dealershipId: { in: ids }, deletedAt: null },
        _count: { _all: true },
      }),
      this.prisma.sale.groupBy({
        by: ['dealershipId'],
        where: { dealershipId: { in: ids }, status: { not: 'CANCELLED' } },
        _count: { _all: true },
      }),
      this.prisma.staff.groupBy({
        by: ['dealershipId'],
        where: { dealershipId: { in: ids } },
        _count: { _all: true },
      }),
    ]);
    for (const id of ids) result.set(id, { cars: 0, sales: 0, staff: 0 });
    for (const r of cars) result.get(r.dealershipId)!.cars = r._count._all;
    for (const r of sales) result.get(r.dealershipId)!.sales = r._count._all;
    for (const r of staff) result.get(r.dealershipId)!.staff = r._count._all;
    return result;
  }

  private async findOrThrow(id: string) {
    const d = await this.prisma.dealership.findUnique({
      where: { id },
      include: COUNTS,
    });
    if (!d) throw notFound();
    return d;
  }

  /** Har bir admin amali audit_log ga: kim (login), qaysi IP'dan va nima o'zgardi. */
  private audit(
    tx: Prisma.TransactionClient,
    dealershipId: string,
    action: string,
    actor: AdminActor,
    details: Record<string, unknown> = {},
  ) {
    return tx.auditLog.create({
      data: {
        dealershipId,
        action,
        entity: 'dealership',
        entityId: dealershipId,
        payload: {
          by: actor.login,
          ip: actor.ip,
          ...details,
        } as Prisma.InputJsonValue,
      },
    });
  }

  async list(q: AdminListDealershipsDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.DealershipWhereInput = {
      AND: [statusWhere(q.status, new Date()), searchWhere(q.search)],
    };
    const [total, rows] = await Promise.all([
      this.prisma.dealership.count({ where }),
      this.prisma.dealership.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    const counts = await this.countsFor(rows.map((r) => r.id));
    const items = await Promise.all(
      rows.map((r) => this.toItem({ ...r, _count: counts.get(r.id) })),
    );
    return {
      items,
      meta: {
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async create(dto: AdminCreateDealershipDto, actor: AdminActor) {
    // Telefon butun tizimda yagona: salon egalari va xodimlar orasida ham.
    const exists =
      (await this.prisma.dealership.findUnique({
        where: { phone: dto.phone },
        select: { id: true },
      })) ??
      (await this.prisma.staff.findUnique({
        where: { phone: dto.phone },
        select: { id: true },
      }));
    if (exists) throw phoneTaken();

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const now = new Date();
    // A-1: obuna bugundan (Toshkent) + `months` oy, shu kun oxirigacha.
    const term = resolveTerm(dto, null, now);
    const paidUntil = term.paidUntil;
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const d = await tx.dealership.create({
          data: {
            name: dto.dealership_name,
            ownerName: dto.owner_name || null,
            phone: dto.phone,
            passwordHash,
            role: 'OWNER',
            isActive: true,
            status: 'ACTIVE',
            ...subscriptionData(term, dto.price, now),
          },
        });
        await this.audit(tx, d.id, 'ADMIN_CREATE', actor, {
          dealership_name: d.name,
          owner_name: d.ownerName,
          phone: d.phone,
          subscription: {
            ...subscriptionAudit(term, dto.price),
            paid_until: tashkentYmd(paidUntil),
          },
        });
        return d;
      });
      return this.toItem({ ...created, _count: { cars: 0, sales: 0, staff: 0 } });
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

  async update(id: string, dto: AdminUpdateDealershipDto, actor: AdminActor) {
    const current = await this.findOrThrow(id);
    const data: Prisma.DealershipUpdateInput = {};
    const changes: Record<string, { from: unknown; to: unknown }> = {};

    if (
      dto.dealership_name !== undefined &&
      dto.dealership_name !== current.name
    ) {
      data.name = dto.dealership_name;
      changes.dealership_name = { from: current.name, to: dto.dealership_name };
    }

    if (dto.owner_name !== undefined) {
      const owner = dto.owner_name || null;
      if (owner !== current.ownerName) {
        data.ownerName = owner;
        changes.owner_name = { from: current.ownerName, to: owner };
      }
    }

    if (dto.status !== undefined) {
      const next = dto.status === 'blocked' ? 'BLOCKED' : 'ACTIVE';
      if (next !== current.status) {
        data.status = next;
        data.blockedAt = next === 'BLOCKED' ? new Date() : null;
        if (next === 'ACTIVE') data.blockedReason = null;
        changes.status = { from: current.status.toLowerCase(), to: dto.status };
      }
    }

    if (dto.paid_until !== undefined) {
      let next: Date | null = null;
      if (dto.paid_until !== null) {
        if (!isValidYmd(dto.paid_until)) {
          throw validationError(`Bunday sana yoʻq: ${dto.paid_until}`);
        }
        next = endOfTashkentDay(dto.paid_until);
      }
      const before = current.paidUntil?.getTime() ?? null;
      if ((next?.getTime() ?? null) !== before) {
        data.paidUntil = next;
        changes.paid_until = {
          from: current.paidUntil ? tashkentYmd(current.paidUntil) : null,
          to: dto.paid_until,
        };
      }
    }

    if (!Object.keys(changes).length) return this.toItem(current);

    let action = 'ADMIN_UPDATE';
    if ('status' in changes) {
      action = dto.status === 'blocked' ? 'ADMIN_BLOCK' : 'ADMIN_UNBLOCK';
    } else if ('paid_until' in changes) {
      action = 'ADMIN_PAID_UNTIL';
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const d = await tx.dealership.update({
        where: { id },
        data,
        include: COUNTS,
      });
      await this.audit(tx, id, action, actor, { changes });
      return d;
    });
    return this.toItem(updated);
  }

  /**
   * A-1: obunani uzaytirish — `months` oy (yoki `days` kun sinov) hozirgi `paid_until` dan qo'shiladi (o'tib ketgan yoki
   * cheklanmagan bo'lsa — bugundan); `until` — qo'lda aniq sana. Narx va oy salonda saqlanadi va AuditLog'ga yoziladi.
   * Qator `FOR UPDATE` bilan qulflanadi: ikki parallel uzaytirish ikkalasi ham qo'shiladi (yo'qolmaydi).
   */
  async extendSubscription(
    id: string,
    dto: AdminExtendSubscriptionDto,
    actor: AdminActor,
  ) {
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ paid_until: Date | null }>>`
        SELECT paid_until FROM dealerships WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) throw notFound();
      const before = rows[0].paid_until;
      const term = resolveTerm(dto, before, now);
      const paidUntil = term.paidUntil;
      const d = await tx.dealership.update({
        where: { id },
        data: subscriptionData(term, dto.price, now),
        include: COUNTS,
      });
      await this.audit(tx, id, 'ADMIN_SUBSCRIPTION', actor, {
        subscription: {
          ...subscriptionAudit(term, dto.price),
          from: before ? tashkentYmd(before) : null,
          to: tashkentYmd(paidUntil),
        },
      });
      return d;
    });
    return this.toItem(updated);
  }

  /**
   * PIN tiklash: parol versiyasi (`passwordChangedAt`) yangilanadi — eski access tokenlar 401 SESSION_REVOKED,
   * egasining barcha refresh tokenlari bekor, xato urinishlar bloki olinadi.
   */
  async resetPassword(id: string, password: string, actor: AdminActor) {
    const d = await this.prisma.dealership.findUnique({
      where: { id },
      select: { id: true, phone: true },
    });
    if (!d) throw notFound();

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.dealership.update({
        where: { id },
        data: {
          passwordHash,
          passwordChangedAt: now,
          failedAttempts: 0,
          lockedUntil: null,
          lockCount: 0,
        },
      });
      await tx.refreshToken.updateMany({
        // Faqat egasining sessiyalari; xodimlar o'z PIN'i bilan ishlashda davom etadi.
        where: { dealershipId: id, staffId: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit(tx, id, 'ADMIN_RESET_PIN', actor);
    });
    clearPhoneAttempts(d.phone);
    return { ok: true };
  }

  /**
   * Egasining kirish blokini olish (xato PIN urinishlari): raqam bo'yicha hisob, blok va bloklar soni
   * (`lockCount` — keyingi blok yana 15 daqiqadan) nolga, xotiradagi telefon+IP hisoblari o'chiriladi.
   * PIN o'zgarmaydi, sessiyalar yopilmaydi; xodimlar va IP bo'yicha hisoblarga tegilmaydi.
   */
  async unlockLogin(id: string, actor: AdminActor) {
    const d = await this.prisma.dealership.findUnique({
      where: { id },
      select: {
        id: true,
        phone: true,
        failedAttempts: true,
        lockedUntil: true,
        lockCount: true,
      },
    });
    if (!d) throw notFound();
    const before = {
      failed_attempts: d.failedAttempts,
      locked_until: d.lockedUntil ? d.lockedUntil.toISOString() : null,
      lock_count: d.lockCount,
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.dealership.update({
        where: { id },
        data: { failedAttempts: 0, lockedUntil: null, lockCount: 0 },
      });
      await this.audit(tx, id, 'ADMIN_UNLOCK_LOGIN', actor, { before });
    });
    clearPhoneAttempts(d.phone);
    return { ok: true };
  }

  async stats() {
    const now = new Date();
    const [total, active, blocked, expired, storage, free] = await Promise.all([
      this.prisma.dealership.count(),
      this.prisma.dealership.count({ where: statusWhere('active', now) }),
      this.prisma.dealership.count({ where: statusWhere('blocked', now) }),
      this.prisma.dealership.count({ where: statusWhere('expired', now) }),
      uploadBytes(),
      diskFreeBytes(),
    ]);
    return {
      dealerships_total: total,
      active,
      blocked,
      expired,
      storage_bytes_total: storage,
      disk_free_bytes: free,
    };
  }
}
