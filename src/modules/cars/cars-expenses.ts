import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { parseDateString } from '../../common/helpers/tashkent-date.helper.js';
import type { CreateExpenseDto } from './dto/create-expense.dto.js';
import { isPurchaseExpenseTitle } from '../../common/helpers/staff-access.helper.js';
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
) {
  await assertCar(dealershipId, carId);

  const expense = await prisma.carExpense.create({
    data: {
      dealershipId,
      carId,
      date: parseDateString(dto.date),
      title: dto.title.trim(),
      amount: BigInt(dto.amount),
    },
  });

  return formatExpense(expense);
}

export async function deleteExpense(
  prisma: PrismaService,
  dealershipId: string,
  expenseId: string,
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

  await prisma.carExpense.delete({ where: { id: expenseId } });

  return { message: 'Xarajat o‘chirildi' };
}
