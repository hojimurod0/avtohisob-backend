import {
  ConflictException,
  UnprocessableEntityException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateCarDto } from './dto/create-car.dto.js';
import { UpdateCarDto } from './dto/update-car.dto.js';
import {
  diffInDays,
  formatDateString,
  getTashkentToday,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  isSpecialPlate,
  validatePassportNumber,
  validatePassportPinfl,
  normalizePlate,
} from '../../common/helpers/format.helper.js';
import {
  buildPaginatedResult,
  parsePagination,
} from '../../common/helpers/pagination.helper.js';
import { GetCarsDto } from './dto/get-cars.dto.js';
import {
  PassportStorageService,
  type PassportSide,
  type UploadedImage,
} from '../../common/services/passport-storage.service.js';

const carPhotoKey = (carId: string) => `car_${carId}`;

@Injectable()
export class CarsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PassportStorageService,
  ) {}

  private formatCar(
    car: any,
    daysInStock: number,
    activeSale?: any,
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
      total_expenses: 0,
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
            where: { status: { in: ['ACTIVE', 'CLOSED'] } },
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
        sales: {
          where: { status: { in: ['ACTIVE', 'CLOSED'] } },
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

    return this.formatCar(car, daysInStock, activeSale);
  }

  async createCar(dealershipId: string, dto: CreateCarDto) {
    const plateNormalized = normalizePlate(dto.plate);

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
      where: { id, dealershipId, deletedAt: null },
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

    const hasHistory =
      (await this.prisma.sale.count({ where: { carId: id } })) > 0;

    await this.prisma.$transaction(async (tx) => {
      if (hasHistory) {
        await tx.car.update({ where: { id }, data: { deletedAt: new Date() } });
      } else {
        await tx.car.delete({ where: { id } });
      }

      await tx.auditLog.create({
        data: {
          dealershipId,
          action: 'car.delete',
          entity: 'car',
          entityId: id,
          payload: {
            model: car.model,
            plate: car.plate,
            soft: hasHistory,
          },
        },
      });
    });

    if (!hasHistory) this.storage.remove(dealershipId, carPhotoKey(id));

    return { message: 'Mashina muvaffaqiyatli o‘chirildi' };
  }

  async uploadSellerPassportPhoto(
    dealershipId: string,
    id: string,
    file: UploadedImage | undefined,
    side: PassportSide,
  ) {
    this.storage.assertValidImage(file);
    await this.findCarOrThrow(dealershipId, id);

    this.storage.save(dealershipId, carPhotoKey(id), side, file!);

    const url = `/cars/${id}/${side === 'back' ? 'passport-photo-back' : 'passport-photo'}`;
    await this.prisma.car.update({
      where: { id },
      data:
        side === 'back'
          ? { sellerPassportPhotoBack: url }
          : { sellerPassportPhoto: url },
    });

    return side === 'back'
      ? { seller_passport_photo_back: url }
      : { seller_passport_photo: url };
  }

  async getSellerPassportPhoto(
    dealershipId: string,
    id: string,
    side: PassportSide,
    res: Response,
  ) {
    const car = await this.findCarOrThrow(dealershipId, id);
    const url =
      side === 'back' ? car.sellerPassportPhotoBack : car.sellerPassportPhoto;

    if (!url) {
      throw new NotFoundException({
        code: 'PASSPORT_PHOTO_NOT_FOUND',
        message: 'Pasport rasmi topilmadi',
      });
    }

    this.storage.send(dealershipId, carPhotoKey(id), side, res);
  }

  private async findCarOrThrow(dealershipId: string, id: string) {
    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId, deletedAt: null },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    return car;
  }
}
