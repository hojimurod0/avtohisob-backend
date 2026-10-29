import {
  ConflictException,
  UnprocessableEntityException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as fs from 'fs';
import { join, extname } from 'path';
import type { Response } from 'express';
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
import {
  isSpecialPlate,
  detectImageMime,
  validatePassportNumber,
  validatePassportPinfl,
  normalizePlate,
} from '../../common/helpers/format.helper.js';
import {
  buildPaginatedResult,
  parsePagination,
} from '../../common/helpers/pagination.helper.js';
import { GetCarsDto } from './dto/get-cars.dto.js';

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
      seller_name: car.sellerName || '',
      seller_phone: car.sellerPhone || '',
      seller_passport: car.sellerPassport || '',
      seller_pinfl: car.sellerPinfl || '',
      seller_passport_photo: car.sellerPassportPhoto || '',
      seller_passport_photo_back: car.sellerPassportPhotoBack || '',
      created_at: car.createdAt,
      updated_at: car.updatedAt,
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

  async getCars(dealershipId: string, query?: GetCarsDto) {
    const today = getTashkentToday();
    const { page, limit, skip } = parsePagination(query);

    const where: any = {
      dealershipId,
      deletedAt: null,
    };

    if (query?.status && query.status.toLowerCase() !== 'all') {
      where.status = query.status.toUpperCase() as any;
    }

    if (query?.q && query.q.trim()) {
      const search = query.q.trim();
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

    const [cars, totalItems] = await Promise.all([
      this.prisma.car.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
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
      }),
      this.prisma.car.count({ where }),
    ]);

    const formattedCars = cars.map((car) => {
      const createdAtStr = formatDateString(car.createdAt);
      const daysInStock = Math.max(0, diffInDays(today, createdAtStr));
      const activeSale = car.sales?.[0] || null;

      return this.formatCar(car, daysInStock, activeSale);
    });

    return buildPaginatedResult(formattedCars, totalItems, page, limit);
  }

  async getCarById(dealershipId: string, id: string) {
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

  async createCar(dealershipId: string, dto: CreateCarDto) {
    const plateNormalized = normalizePlate(dto.plate);

    // Check if duplicate plate exists in stock (only for real, non-special license plates)
    if (!isSpecialPlate(plateNormalized)) {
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
    }

    if (
      dto.seller_phone &&
      dto.seller_phone.trim() !== '' &&
      !/^\+998\d{9}$/.test(dto.seller_phone.trim())
    ) {
      throw new UnprocessableEntityException({
        code: 'INVALID_SELLER_PHONE',
        message:
          'Telefon raqami noto‘g‘ri (+998XXXXXXXXX formatida bo‘lishi kerak)',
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
        sellerName: (dto.seller_name || '').trim(),
        sellerPhone: (dto.seller_phone || '').trim(),
        sellerPassport: validatePassportNumber(dto.seller_passport),
        sellerPinfl: validatePassportPinfl(dto.seller_pinfl),
      },
    });

    return this.formatCar(car, 0);
  }

  async updateCar(dealershipId: string, id: string, dto: UpdateCarDto) {
    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId, deletedAt: null },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    if (
      dto.seller_phone !== undefined &&
      dto.seller_phone !== null &&
      dto.seller_phone.trim() !== '' &&
      !/^\+998\d{9}$/.test(dto.seller_phone.trim())
    ) {
      throw new UnprocessableEntityException({
        code: 'INVALID_SELLER_PHONE',
        message:
          'Telefon raqami noto‘g‘ri (+998XXXXXXXXX formatida bo‘lishi kerak)',
      });
    }

    if (String(car.status).toUpperCase() !== 'STOCK') {
      // Sotilgan mashinada ham seller_* ni tahrirlash mumkin bo'lsin (boshqa maydonlar — eski qoida).
      if (
        dto.model !== undefined ||
        dto.year !== undefined ||
        dto.plate !== undefined ||
        dto.price !== undefined
      ) {
        throw new ConflictException({
          code: 'CAR_ALREADY_SOLD',
          message: 'Sotilgan mashinani tahrirlab boʻlmaydi',
        });
      }
    }

    const data: any = {};
    if (dto.model !== undefined) data.model = dto.model;
    if (dto.year !== undefined) data.year = dto.year;
    if (dto.plate !== undefined) {
      const plateNormalized = normalizePlate(dto.plate);
      if (!isSpecialPlate(plateNormalized)) {
        const existingInStock = await this.prisma.car.findFirst({
          where: {
            id: { not: id },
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
      }
      data.plate = dto.plate;
      data.plateNormalized = plateNormalized;
    }

    if (dto.price !== undefined) data.price = BigInt(dto.price);
    if (dto.seller_name !== undefined) data.sellerName = dto.seller_name.trim();
    if (dto.seller_phone !== undefined)
      data.sellerPhone = dto.seller_phone.trim();
    if (dto.seller_passport !== undefined)
      data.sellerPassport = validatePassportNumber(dto.seller_passport);
    if (dto.seller_pinfl !== undefined)
      data.sellerPinfl = validatePassportPinfl(dto.seller_pinfl);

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

  async deleteCar(dealershipId: string, id: string) {
    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Ma’lumot topilmadi',
      });
    }

    if (String(car.status).toUpperCase() !== 'STOCK') {
      throw new ConflictException({
        code: 'CANNOT_DELETE_SOLD_CAR',
        message: 'Faqat omborda turgan mashinani o‘chirish mumkin',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // 1. Agar mashinaga bog'langan sotuvlar bo'lsa (masalan, bekor qilingan sotuvlar), ularning to'lovlarini va sotuvini tozalash
      const sales = await tx.sale.findMany({ where: { carId: id } });
      const saleIds = sales.map((s) => s.id);
      if (saleIds.length > 0) {
        await tx.payment.deleteMany({ where: { saleId: { in: saleIds } } });
        await tx.sale.deleteMany({ where: { id: { in: saleIds } } });
      }

      // 2. Mashinaga qilingan xarajatlarni to'liq o'chirish
      await tx.carExpense.deleteMany({ where: { carId: id } });

      // 3. Mashinaning o'zini bazadan butunlay o'chirish (hard delete)
      await tx.car.delete({ where: { id } });

      // 4. Audit log
      await tx.auditLog.create({
        data: {
          dealershipId,
          action: 'car.delete',
          entity: 'car',
          entityId: id,
          payload: {
            model: car.model,
            plate: car.plate,
          },
        },
      });
    });

    return { message: 'Mashina muvaffaqiyatli o‘chirildi' };
  }

  async getExpenses(dealershipId: string, carId: string) {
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

  async addExpense(dealershipId: string, carId: string, dto: CreateExpenseDto) {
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

  async deleteExpense(dealershipId: string, expenseId: string) {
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

  private getPassportStorageDir(dealershipId: string): string {
    const baseDir =
      process.env.UPLOAD_DIR || join(process.cwd(), 'storage', 'passports');
    const dir = join(baseDir, dealershipId);

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    return dir;
  }

  private deleteSellerPassportPhotoFile(
    dealershipId: string,
    carId: string,
    side: 'front' | 'back' | 'both' = 'both',
  ): void {
    try {
      const dir = this.getPassportStorageDir(dealershipId);
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          if (
            (side === 'front' || side === 'both') &&
            file.startsWith(`car_${carId}.`)
          ) {
            fs.unlinkSync(join(dir, file));
          }
          if (
            (side === 'back' || side === 'both') &&
            file.startsWith(`car_${carId}_back.`)
          ) {
            fs.unlinkSync(join(dir, file));
          }
        }
      }
    } catch {
      // ignore
    }
  }

  async uploadSellerPassportPhoto(
    dealershipId: string,
    id: string,
    file?: { buffer: Buffer; mimetype: string; size: number },
    side: 'front' | 'back' = 'front',
  ) {
    if (!file) {
      throw new UnprocessableEntityException({
        code: 'INVALID_PASSPORT_PHOTO',
        message: "Rasm JPG/PNG formatda va 8 MB dan kichik bo'lishi kerak",
      });
    }

    const detectedMime = detectImageMime(file.buffer);
    const maxSizeBytes = 8 * 1024 * 1024;

    if (!detectedMime || file.size > maxSizeBytes) {
      throw new UnprocessableEntityException({
        code: 'INVALID_PASSPORT_PHOTO',
        message: "Rasm JPG/PNG formatda va 8 MB dan kichik bo'lishi kerak",
      });
    }

    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId, deletedAt: null },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const ext =
      detectedMime === 'image/png'
        ? 'png'
        : detectedMime === 'image/webp'
          ? 'webp'
          : 'jpg';

    this.deleteSellerPassportPhotoFile(dealershipId, id, side);

    const dir = this.getPassportStorageDir(dealershipId);
    const filename =
      side === 'back' ? `car_${id}_back.${ext}` : `car_${id}.${ext}`;
    const filePath = join(dir, filename);
    fs.writeFileSync(filePath, file.buffer);

    const relativeUrl =
      side === 'back'
        ? `/cars/${id}/passport-photo-back`
        : `/cars/${id}/passport-photo`;

    const updateData =
      side === 'back'
        ? { sellerPassportPhotoBack: relativeUrl }
        : { sellerPassportPhoto: relativeUrl };

    await this.prisma.car.update({
      where: { id },
      data: updateData,
    });

    return side === 'back'
      ? { seller_passport_photo_back: relativeUrl }
      : { seller_passport_photo: relativeUrl };
  }

  async getSellerPassportPhoto(
    dealershipId: string,
    id: string,
    side: 'front' | 'back',
    res: Response,
  ) {
    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId, deletedAt: null },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const photoUrl =
      side === 'back' ? car.sellerPassportPhotoBack : car.sellerPassportPhoto;

    if (!photoUrl) {
      throw new NotFoundException({
        code: 'PASSPORT_PHOTO_NOT_FOUND',
        message: 'Pasport rasmi topilmadi',
      });
    }

    const dir = this.getPassportStorageDir(dealershipId);
    let foundFile: string | null = null;
    const prefix = side === 'back' ? `car_${id}_back.` : `car_${id}.`;

    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir);
      for (const f of files) {
        if (f.startsWith(prefix)) {
          foundFile = join(dir, f);
          break;
        }
      }
    }

    if (!foundFile || !fs.existsSync(foundFile)) {
      throw new NotFoundException({
        code: 'PASSPORT_PHOTO_NOT_FOUND',
        message: 'Pasport rasmi topilmadi',
      });
    }

    const ext = extname(foundFile).toLowerCase();
    let mime = 'image/jpeg';
    if (ext === '.png') mime = 'image/png';
    else if (ext === '.webp') mime = 'image/webp';

    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.sendFile(foundFile);
  }
}
