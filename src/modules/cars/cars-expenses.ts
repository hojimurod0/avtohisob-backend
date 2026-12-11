import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import { parseDateString } from '../../common/helpers/tashkent-date.helper.js';
import type { CreateExpenseDto } from './dto/create-expense.dto.js';
import {
  type Actor,
  isPurchaseExpenseTitle,
  PURCHASE_EXPENSE_TITLE,
} from '../../common/helpers/staff-access.helper.js';
import { formatExpense, type CarCostSums } from './cars-format.js';

/** Mashina xarajatlari uchun vositalar (CarsService beradi). */
export type CarExpensesContext = {
  prisma: PrismaService;
  /** Mashina shu dilerniki va o'chirilmaganligini tekshiradi. */
  assertCar: (dealershipId: string, carId: string) => Promise<unknown>;
};

/**
 * Mashinalar bo'yicha jami xarajat va shundan "Mashina olingan narxi" (bitta agregat so'rov, P-6/S-5).
 * `(car_id, title)` bo'yicha guruhlanadi — sarlavha JS'da veb/mobil bilan AYNAN bir xil qoida bilan tekshiriladi.
 */
export async function expenseTotals(
  prisma: PrismaService,
  dealershipId: string,
  carIds: string[],
) {
  const map = new Map<string, CarCostSums>();
  if (carIds.length === 0) return map;

  const rows = await prisma.carExpense.groupBy({
    by: ['carId', 'title'],
    where: { dealershipId, carId: { in: carIds } },
    _sum: { amount: true },
  });
  for (const r of rows) {
    const amount = Number(r._sum.amount ?? 0);
    const cur = map.get(r.carId) ?? { total: 0, purchase: 0 };
    cur.total += amount;
    if (isPurchaseExpenseTitle(r.title)) cur.purchase += amount;
    map.set(r.carId, cur);
  }
  return map;
}

export async function getExpenses(
  { prisma, assertCar }: CarExpensesContext,
  dealershipId: string,
  carId: string,
) {
  await assertCar(dealershipId, carId);

  const list = await prisma.carExpense.findMany({
    where: { dealershipId, carId },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  });

  return list.map((e) => formatExpense(e));
}

/** Bitta so'rovdagi mashinalar chegarasi (veb shunchadan bo'lib yuboradi). */
export const BULK_EXPENSES_MAX_CARS = 200;

/**
 * Bir nechta mashina xarajatlari bitta so'rovda (veb Foyda/Saqlash sahifalari: har mashinaga alohida so'rov
 * yuborilganda 100+ mashinada throttle 429 berardi — server-oldi audit A6).
 * Boshqa dilerning yoki o'chirilgan mashinalar id lari xato bermaydi — ular uchun shunchaki hech narsa qaytmaydi.
 */
export async function getExpensesForCars(
  prisma: PrismaService,
  dealershipId: string,
  carIdsRaw: string,
) {
  const carIds = [
    ...new Set(
      carIdsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  if (carIds.length === 0) {
    throw new BadRequestException('car_ids boʻsh');
  }
  if (carIds.length > BULK_EXPENSES_MAX_CARS) {
    throw new BadRequestException(
      `Koʻpi bilan ${BULK_EXPENSES_MAX_CARS} ta mashina`,
    );
  }

  const list = await prisma.carExpense.findMany({
    where: {
      dealershipId,
      carId: { in: carIds },
      car: { dealershipId, deletedAt: null },
    },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  });

  return list.map((e) => formatExpense(e));
}

export async function addExpense(
  { prisma, assertCar }: CarExpensesContext,
  dealershipId: string,
  carId: string,
  dto: CreateExpenseDto,
  actor?: Actor,
) {
  await assertCar(dealershipId, carId);

  const title = dto.title.trim();
  // O-4: olingan narx bitta yozuv. Almashtirish — avval eskisini o'chirish (klientlar shunday qiladi), keyin yangisini qo'shish.
  if (isPurchaseExpenseTitle(title)) {
    const existing = await prisma.carExpense.findFirst({
      where: {
        dealershipId,
        carId,
        title: { equals: PURCHASE_EXPENSE_TITLE, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException({
        code: 'PURCHASE_PRICE_EXISTS',
        message:
          'Olingan narx allaqachon kiritilgan. Oʻzgartirish uchun eskisini oʻchiring (faqat egasi).',
      });
    }
  }

  const expense = await prisma.$transaction(async (tx) => {
    const row = await tx.carExpense.create({
      data: {
        dealershipId,
        carId,
        date: parseDateString(dto.date),
        title,
        amount: BigInt(dto.amount),
        createdByUserId: actor?.userId ?? null,
        createdByName: actor?.name ?? null,
      },
    });
    await tx.auditLog.create({
      data: expenseAudit('car.expense.add', dealershipId, row.id, actor, {
        car_id: carId,
        title,
        amount: dto.amount,
        date: dto.date,
      }),
    });
    return row;
  });

  return formatExpense(expense);
}

function expenseAudit(
  action: string,
  dealershipId: string,
  expenseId: string,
  actor: Actor | undefined,
  payload: Record<string, unknown>,
): Prisma.AuditLogUncheckedCreateInput {
  return {
    dealershipId,
    action,
    entity: 'car_expense',
    entityId: expenseId,
    payload: {
      by: actor ? { id: actor.userId, name: actor.name } : null,
      ...payload,
    } as Prisma.InputJsonValue,
  };
}

export async function deleteExpense(
  prisma: PrismaService,
  dealershipId: string,
  expenseId: string,
  actor?: Actor,
) {
  const expense = await prisma.carExpense.findFirst({
    where: { id: expenseId, dealershipId },
  });

  if (!expense) {
    throw new NotFoundException({
      code: 'EXPENSE_NOT_FOUND',
      message: 'Xarajat topilmadi',
    });
  }

  await prisma.$transaction(async (tx) => {
    await tx.carExpense.delete({ where: { id: expenseId } });
    await tx.auditLog.create({
      data: expenseAudit('car.expense.delete', dealershipId, expenseId, actor, {
        car_id: expense.carId,
        title: expense.title,
        amount: Number(expense.amount),
        added_by: expense.createdByName ?? null,
      }),
    });
  });

  return { message: 'Xarajat o‘chirildi' };
}
