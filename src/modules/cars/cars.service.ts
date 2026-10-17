import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateCarDto } from './dto/create-car.dto.js';
import { UpdateCarDto } from './dto/update-car.dto.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import {
  diffInDays,
  formatDateString,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import { normalizePlate } from '../../common/helpers/format.helper.js';

@Injectable()
export class CarsService {
  constructor(private readonly prisma: PrismaService) {}

  private formatCar(
    car: any,
    daysInStock: number,
    activeSale?: any,
    expenses?: any[],
  ) {
    return {
      id: car.id,
      model: car.model,
      year: car.year,
      plate: car.plate,
      status: String(car.status).toLowerCase(),
      price: Number(car.price),
      purchase_price: Number(car.purchasePrice),
      mileage: car.mileage,
      color: car.color,
      vin: car.vin,
      photo: car.photo,
      note: car.note,
      created_at: car.createdAt,
      days_in_stock: daysInStock,
      ...(expenses !== undefined
        ? {
            expenses: expenses.map((e) => ({
              id: e.id,
              date: formatDateString(e.date),
              title: e.title,
              amount: Number(e.amount),
            })),
          }
        : {}),
      sale: activeSale
        ? {
            id: activeSale.id,
            buyer_name: activeSale.buyerName,
            buyer_phone: activeSale.buyerPhone,
            type: String(activeSale.type).toLowerCase(),
            price: Number(activeSale.price),
            sale_date: formatDateString(activeSale.saleDate),
          }
        : null,
    };
  }

  async getCars(dealershipId: number, status?: string, q?: string) {
    const today = getTashkentToday();

    const where: any = {
      dealershipId,
      deletedAt: null,
    };

    if (status && status.toLowerCase() !== 'all') {
      where.status = status.toUpperCase() as any;
    }

    if (q && q.trim()) {
      const search = q.trim();
      const searchNormalized = normalizePlate(search);

      where.OR = [
        { model: { contains: search, mode: 'insensitive' } },
        { plate: { contains: search, mode: 'insensitive' } },
        { plateNormalized: { contains: searchNormalized } },
      ];

      const yearNum = Number(search);
      if (!isNaN(yearNum)) {
        where.OR.push({ year: yearNum });
      }
    }

    const cars = await this.prisma.car.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        sales: {
          where: { status: 'ACTIVE' },
          select: {
            id: true,
            buyerName: true,
            buyerPhone: true,
            type: true,
            price: true,
            saleDate: true,
          },
          take: 1,
        },
      },
    });

    return cars.map((car) => {
      const createdAtStr = formatDateString(car.createdAt);
      const daysInStock = Math.max(0, diffInDays(today, createdAtStr));
      const activeSale = car.sales?.[0] || null;

      return this.formatCar(car, daysInStock, activeSale);
    });
  }

  async getCarById(dealershipId: number, id: number) {
    const today = getTashkentToday();

    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId, deletedAt: null },
      include: {
        expenses: {
          orderBy: { date: 'desc' },
        },
        sales: {
          where: { status: 'ACTIVE' },
          select: {
            id: true,
            buyerName: true,
            buyerPhone: true,
            type: true,
            price: true,
            saleDate: true,
          },
          take: 1,
        },
      },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const createdAtStr = formatDateString(car.createdAt);
    const daysInStock = Math.max(0, diffInDays(today, createdAtStr));
    const activeSale = car.sales?.[0] || null;

    return this.formatCar(car, daysInStock, activeSale, car.expenses);
  }

  async createCar(dealershipId: number, dto: CreateCarDto) {
    const plateNormalized = normalizePlate(dto.plate);

    // Check if duplicate plate exists in stock
    const existingInStock = await this.prisma.car.findFirst({
      where: {
        dealershipId,
        plateNormalized,
        status: 'STOCK',
        deletedAt: null,
      },
    });

    if (existingInStock) {
      throw new ConflictException({
        code: 'CAR_ALREADY_IN_STOCK',
        message: 'Bu davlat raqamli mashina omborda mavjud',
      });
    }

    const car = await this.prisma.car.create({
      data: {
        dealershipId,
        model: dto.model,
        year: dto.year,
        plate: dto.plate,
        plateNormalized,
        status: 'STOCK',
        price: BigInt(dto.price || 0),
        purchasePrice: BigInt(dto.purchase_price || 0),
        mileage: dto.mileage ?? null,
        color: dto.color || '',
        vin: dto.vin || '',
        photo: dto.photo || '',
        note: dto.note || '',
      },
    });

    return this.formatCar(car, 0);
  }

  async updateCar(dealershipId: number, id: number, dto: UpdateCarDto) {
    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId, deletedAt: null },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    if (String(car.status).toUpperCase() !== 'STOCK') {
      throw new ConflictException({
        code: 'CAR_ALREADY_SOLD',
        message: 'Sotilgan mashinani tahrirlab boʻlmaydi',
      });
    }

    const data: any = {};
    if (dto.model !== undefined) data.model = dto.model;
    if (dto.year !== undefined) data.year = dto.year;
    if (dto.plate !== undefined) {
      data.plate = dto.plate;
      data.plateNormalized = normalizePlate(dto.plate);
    }
    if (dto.price !== undefined) data.price = BigInt(dto.price);
    if (dto.purchase_price !== undefined)
      data.purchasePrice = BigInt(dto.purchase_price);
    if (dto.mileage !== undefined) data.mileage = dto.mileage;
    if (dto.color !== undefined) data.color = dto.color;
    if (dto.vin !== undefined) data.vin = dto.vin;
    if (dto.photo !== undefined) data.photo = dto.photo;
    if (dto.note !== undefined) data.note = dto.note;

    const updated = await this.prisma.car.update({
      where: { id },
      data,
    });

    const today = getTashkentToday();
    const daysInStock = Math.max(
      0,
      diffInDays(today, formatDateString(updated.createdAt)),
    );

    return this.formatCar(updated, daysInStock);
  }

  async deleteCar(dealershipId: number, id: number) {
    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId, deletedAt: null },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    if (String(car.status).toUpperCase() !== 'STOCK') {
      throw new ConflictException({
        code: 'CANNOT_DELETE_SOLD_CAR',
        message: 'Faqat omborda turgan mashinani oʻchirish mumkin',
      });
    }

    await this.prisma.car.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return { message: 'Mashina muvaffaqiyatli oʻchirildi' };
  }

  async getExpenses(dealershipId: number, carId: number) {
    const car = await this.prisma.car.findFirst({
      where: { id: carId, dealershipId, deletedAt: null },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const expenses = await this.prisma.carExpense.findMany({
      where: { carId, dealershipId },
      orderBy: { date: 'desc' },
    });

    return expenses.map((e) => ({
      id: e.id,
      car_id: e.carId,
      date: formatDateString(e.date),
      title: e.title,
      amount: Number(e.amount),
      created_at: e.createdAt,
    }));
  }

  async addExpense(dealershipId: number, carId: number, dto: CreateExpenseDto) {
    const car = await this.prisma.car.findFirst({
      where: { id: carId, dealershipId, deletedAt: null },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const expense = await this.prisma.carExpense.create({
      data: {
        dealershipId,
        carId,
        date: parseDateString(dto.date),
        title: dto.title,
        amount: BigInt(dto.amount),
      },
    });

    return {
      id: expense.id,
      car_id: expense.carId,
      date: formatDateString(expense.date),
      title: expense.title,
      amount: Number(expense.amount),
      created_at: expense.createdAt,
    };
  }

  async deleteExpense(dealershipId: number, expenseId: number) {
    const expense = await this.prisma.carExpense.findFirst({
      where: { id: expenseId, dealershipId },
    });

    if (!expense) {
      throw new NotFoundException({
        code: 'EXPENSE_NOT_FOUND',
        message: 'Xarajat topilmadi',
      });
    }

    await this.prisma.carExpense.delete({
      where: { id: expenseId },
    });

    return { message: 'Xarajat muvaffaqiyatli oʻchirildi' };
  }
}
