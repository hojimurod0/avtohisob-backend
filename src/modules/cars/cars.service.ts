import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Actor } from '../../common/helpers/staff-access.helper.js';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateCarDto } from './dto/create-car.dto.js';
import { UpdateCarDto } from './dto/update-car.dto.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import { getTashkentToday } from '../../common/helpers/tashkent-date.helper.js';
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
import { carGalleryFileKey } from './car-photos.service.js';
import {
  assertSellerPhone,
  buildCarsWhere,
  carPhotoKey,
  daysInStockOf,
  formatCar,
} from './cars-format.js';
import {
  addExpense,
  deleteExpense,
  expenseTotals,
  getExpenses,
  getExpensesForCars,
  type CarExpensesContext,
} from './cars-expenses.js';

/** Faol yoki yopilgan sotuv (mashina kartasida xaridor ko'rinadi). */
const activeSaleInclude = {
  where: { status: { in: ['ACTIVE', 'CLOSED'] } },
  select: {
    id: true,
    buyerName: true,
    buyerPhone: true,
    type: true,
    price: true,
    saleDate: true,
    status: true,
    createdByUserId: true,
    createdByName: true,
  },
  take: 1,
} satisfies Prisma.Car$salesArgs;

/**
 * Mashinalar ombori: ro'yxat, qo'shish, tahrirlash, o'chirish va sotuvchi pasporti.
 * Javob formati va filtrlar `cars-format`, xarajatlar `cars-expenses`,
 * galereya rasmlari `car-photos.service` faylida.
 */
@Injectable()
export class CarsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PassportStorageService,
  ) {}

  private get expensesContext(): CarExpensesContext {
    return {
      prisma: this.prisma,
      assertCar: (dealershipId, carId) =>
        this.findCarOrThrow(dealershipId, carId),
    };
  }

  async getCars(dealershipId: string, query?: GetCarsDto) {
    const today = getTashkentToday();
    const { page, limit, skip } = parsePagination(query);
    const where = buildCarsWhere(dealershipId, query);

    const [cars, totalItems] = await Promise.all([
      this.prisma.car.findMany({
        where,
        // P-11: bir xil vaqtda `id` hal qiladi — sahifalar orasida takror/yo'qolish yo'q.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        include: {
          // P-5 (o'lchangan): Prisma `take: 1` ni xotirada qo'llaydi, `_count` esa butun
          // car_photos jadvalini GROUP BY qiladi (5,4 → 26 ms) — shuning uchun faqat id lar.
          photos: {
            select: { id: true },
            orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          },
          sales: activeSaleInclude,
        },
      }),
      this.prisma.car.count({ where }),
    ]);

    const sums = await expenseTotals(
      this.prisma,
      dealershipId,
      cars.map((c) => c.id),
    );

    const formattedCars = cars.map((car) => {
      const activeSale = car.sales?.[0] || null;

      return formatCar(
        car,
        daysInStockOf(car.createdAt, today),
        activeSale,
        sums.get(car.id),
      );
    });

    return buildPaginatedResult(formattedCars, totalItems, page, limit);
  }

  async getCarById(dealershipId: string, id: string) {
    const today = getTashkentToday();

    const car = await this.prisma.car.findFirst({
      where: { id, dealershipId, deletedAt: null },
      include: { sales: activeSaleInclude },
    });

    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Maʼlumot topilmadi',
      });
    }

    const activeSale = car.sales?.[0] || null;
    const sums = await expenseTotals(this.prisma, dealershipId, [car.id]);

    return formatCar(
      car,
      daysInStockOf(car.createdAt, today),
      activeSale,
      sums.get(car.id),
    );
  }

  /** Mashina qo'shish/tahrirlash auditi (X-4): pasport/PINFL/telefon qiymatlari logga TUSHMAYDI. */
  private carAudit(
    tx: Prisma.TransactionClient,
    dealershipId: string,
    action: 'CAR_CREATE' | 'CAR_UPDATE',
    carId: string,
    actor: Actor | undefined,
    payload: Record<string, unknown>,
  ) {
    return tx.auditLog.create({
      data: {
        dealershipId,
        action,
        entity: 'car',
        entityId: carId,
        payload: {
          by: actor ? { id: actor.userId, name: actor.name } : null,
          ...payload,
        } as Prisma.InputJsonValue,
      },
    });
  }

  async createCar(dealershipId: string, dto: CreateCarDto, actor?: Actor) {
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

    assertSellerPhone(dto.seller_phone);

    const car = await this.prisma.$transaction(async (tx) => {
      const created = await tx.car.create({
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
          color: (dto.color ?? '').trim(),
          mileage: dto.mileage ?? null,
          // S-6: kim qo'shgani faqat auth'dagi foydalanuvchidan (body'dagi ismga ishonilmaydi).
          createdByUserId: actor?.userId ?? null,
          createdByName: actor?.name ?? null,
        },
      });
      await this.carAudit(tx, dealershipId, 'CAR_CREATE', created.id, actor, {
        model: created.model,
        year: created.year,
        plate: created.plate,
        price: Number(created.price),
      });
      return created;
    });

    return formatCar(car, 0);
  }

  async updateCar(
    dealershipId: string,
    id: string,
    dto: UpdateCarDto,
    actor?: Actor,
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

    assertSellerPhone(dto.seller_phone);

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

    const data: Prisma.CarUpdateInput = {};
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
    // Rang: null/"" → "" (tozalash); probeg: null → null (tozalash).
    if (dto.color !== undefined) data.color = (dto.color ?? '').trim();
    if (dto.mileage !== undefined) data.mileage = dto.mileage ?? null;

    // X-4: model/yil/raqam/narx — qiymati bilan; sotuvchi ism/telefon/pasport/PINFL — faqat qaysi maydon
    // o'zgargani (qiymatlar logga tushmaydi).
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (dto.model !== undefined && dto.model !== car.model) {
      changes.model = { from: car.model, to: dto.model };
    }
    if (dto.year !== undefined && dto.year !== car.year) {
      changes.year = { from: car.year, to: dto.year };
    }
    if (dto.plate !== undefined && dto.plate !== car.plate) {
      changes.plate = { from: car.plate, to: dto.plate };
    }
    if (dto.price !== undefined && dto.price !== Number(car.price)) {
      changes.price = { from: Number(car.price), to: dto.price };
    }
    if (data.color !== undefined && data.color !== car.color) {
      changes.color = { from: car.color, to: data.color };
    }
    if (data.mileage !== undefined && data.mileage !== car.mileage) {
      changes.mileage = { from: car.mileage, to: data.mileage };
    }
    const sellerBefore = {
      seller_name: car.sellerName,
      seller_phone: car.sellerPhone,
      seller_passport: car.sellerPassport,
      seller_pinfl: car.sellerPinfl,
    };
    const sellerFields = (
      Object.keys(sellerBefore) as Array<keyof typeof sellerBefore>
    ).filter(
      (k) => dto[k] !== undefined && dto[k]!.trim() !== sellerBefore[k],
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.car.update({
        where: { id },
        data,
        include: { sales: activeSaleInclude },
      });
      if (Object.keys(changes).length || sellerFields.length) {
        await this.carAudit(tx, dealershipId, 'CAR_UPDATE', id, actor, {
          changes,
          ...(sellerFields.length ? { seller_fields: sellerFields } : {}),
        });
      }
      return u;
    });

    const today = getTashkentToday();
    const sums = await expenseTotals(this.prisma, dealershipId, [id]);

    return formatCar(
      updated,
      daysInStockOf(updated.createdAt, today),
      updated.sales?.[0] || null,
      sums.get(id),
    );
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
    const gallery = await this.prisma.carPhoto.findMany({
      where: { carId: id, dealershipId },
      select: { id: true },
    });

    await this.prisma.$transaction(async (tx) => {
      if (hasHistory) {
        await tx.car.update({ where: { id }, data: { deletedAt: new Date() } });
        await tx.carPhoto.deleteMany({ where: { carId: id, dealershipId } });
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

    if (!hasHistory) await this.storage.remove(dealershipId, carPhotoKey(id));
    await Promise.all(
      gallery.map((p) =>
        this.storage.remove(dealershipId, carGalleryFileKey(p.id)),
      ),
    );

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

    await this.storage.save(dealershipId, carPhotoKey(id), side, file!);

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

    await this.storage.send(dealershipId, carPhotoKey(id), side, res);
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

  async getExpenses(dealershipId: string, carId: string) {
    return getExpenses(this.expensesContext, dealershipId, carId);
  }

  async getExpensesForCars(dealershipId: string, carIds: string) {
    return getExpensesForCars(this.prisma, dealershipId, carIds);
  }

  async addExpense(
    dealershipId: string,
    carId: string,
    dto: CreateExpenseDto,
    actor?: Actor,
  ) {
    return addExpense(this.expensesContext, dealershipId, carId, dto, actor);
  }

  async deleteExpense(
    dealershipId: string,
    expenseId: string,
    actor?: Actor,
  ) {
    return deleteExpense(this.prisma, dealershipId, expenseId, actor);
  }
}
