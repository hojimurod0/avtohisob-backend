import { UnprocessableEntityException } from '@nestjs/common';
import type { Car, CarExpense, CarStatus, Prisma, Sale } from '@prisma/client';
import {
  diffInDays,
  formatDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatCreatedBy,
  normalizePlate,
} from '../../common/helpers/format.helper.js';
import type { GetCarsDto } from './dto/get-cars.dto.js';

/** Sotuvchi pasporti rasmi saqlanadigan kalit (sotuv pasportidan ajratish uchun `car_` prefiksi). */
export const carPhotoKey = (carId: string) => `car_${carId}`;

export type CarActiveSale = Pick<
  Sale,
  'id' | 'buyerName' | 'buyerPhone' | 'type' | 'price' | 'saleDate'
> &
  Partial<Pick<Sale, 'status' | 'createdByUserId' | 'createdByName'>>;

/** Mashina xarajatlari: jami (olingan narx yozuvi bilan) va shundan "Mashina olingan narxi". */
export interface CarCostSums {
  total: number;
  purchase: number;
}

/**
 * S-5: individual tannarx va foyda (veb `lib/costs.ts` va mobil `costs.dart` bilan bir xil formula):
 * tannarx = olingan narx + mashina xarajatlari; foyda = sotuv narxi − tannarx.
 * Foyda faqat sotilgan (faol/yopilgan sotuvi bor) va olingan narxi kiritilgan mashinada; aks holda `null`
 * (sotilmagan mashinaga realizatsiya qilinmagan foyda ko'rsatilmaydi). Nasiyada ham foyda shartnoma narxidan
 * hisoblanadi — tushum (to'lovlar) bilan aralashtirilmaydi.
 */
export function carCostFields(
  sums: CarCostSums | undefined,
  status: CarStatus | string,
  activeSale?: Pick<Sale, 'price'> | null,
) {
  const total = sums?.total ?? 0;
  const purchase = sums?.purchase ?? 0;
  const sold = String(status).toUpperCase() === 'SOLD' && !!activeSale;
  return {
    purchase_price: purchase,
    expenses_total: total - purchase,
    cost_total: total,
    profit: sold && purchase > 0 ? Number(activeSale!.price) - total : null,
  };
}

/** Mashina ro'yxatda bo'lsa, `photos` faqat id lar bilan keladi (muqova va soni uchun). */
export type FormattableCar = Car & { photos?: Array<{ id: string }> };

/** Mashina omborga kelganidan beri o'tgan kunlar (manfiy bo'lmaydi). */
export function daysInStockOf(createdAt: Date, today: string) {
  return Math.max(0, diffInDays(today, formatDateString(createdAt)));
}

export function formatCar(
  car: FormattableCar,
  daysInStock: number,
  activeSale?: CarActiveSale | null,
  sums?: CarCostSums,
) {
  return {
    id: car.id,
    model: car.model,
    year: car.year,
    plate: car.plate,
    status: String(car.status).toLowerCase(),
    price: Number(car.price),
    /** Barcha xarajatlar yig'indisi ("Mashina olingan narxi" yozuvi bilan) — eski kontrakt, o'zgarmagan. */
    total_expenses: sums?.total ?? 0,
    ...carCostFields(sums, car.status, activeSale),
    seller_name: car.sellerName || '',
    seller_phone: car.sellerPhone || '',
    seller_passport: car.sellerPassport || '',
    seller_pinfl: car.sellerPinfl || '',
    seller_passport_photo: car.sellerPassportPhoto || '',
    seller_passport_photo_back: car.sellerPassportPhotoBack || '',
    /** Rangi (eski mashinalarda "") va probegi km (kiritilmagan bo'lsa null). */
    color: car.color ?? '',
    mileage: car.mileage ?? null,
    created_at: car.createdAt,
    updated_at: car.updatedAt,
    /** S-6: kim omborga qo'shgan (eski mashinalarda null). */
    created_by: formatCreatedBy(car),
    days_in_stock: daysInStock,
    // Faqat ro'yxatda (rasmlar so'ralganda): kartadagi kichik rasm uchun.
    ...(Array.isArray(car.photos)
      ? {
          cover_photo_id: car.photos[0]?.id ?? null,
          photo_count: car.photos.length,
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
          /** S-7: sotuv holati (active | closed) va kim sotgan (eski sotuvlarda null). */
          status: activeSale.status ? String(activeSale.status).toLowerCase() : null,
          sold_by: formatCreatedBy(activeSale),
        }
      : null,
  };
}

export function formatExpense(e: CarExpense) {
  return {
    id: e.id,
    car_id: e.carId,
    date: formatDateString(e.date),
    title: e.title,
    amount: Number(e.amount),
    created_at: e.createdAt,
    created_by_name: e.createdByName ?? null,
  };
}

/** GET /cars filtri: o'chirilmaganlar, holat va qidiruv (model, raqam, yil). */
export function buildCarsWhere(
  dealershipId: string,
  query?: GetCarsDto,
): Prisma.CarWhereInput {
  const where: Prisma.CarWhereInput = {
    dealershipId,
    deletedAt: null,
  };

  if (query?.status && query.status.toLowerCase() !== 'all') {
    where.status = query.status.toUpperCase() as CarStatus;
  }

  if (query?.q && query.q.trim()) {
    const search = query.q.trim();
    const searchNormalized = normalizePlate(search);

    const or: Prisma.CarWhereInput[] = [
      { model: { contains: search, mode: 'insensitive' } },
      { plate: { contains: search, mode: 'insensitive' } },
      { plateNormalized: { contains: searchNormalized } },
    ];

    const yearNum = Number(search);
    if (!isNaN(yearNum)) {
      or.push({ year: yearNum });
    }
    where.OR = or;
  }

  return where;
}

/** Sotuvchi telefoni bo'sh bo'lishi mumkin, aks holda +998XXXXXXXXX ko'rinishida. */
export function assertSellerPhone(phone: string | null | undefined) {
  if (
    phone !== undefined &&
    phone !== null &&
    phone.trim() !== '' &&
    !/^\+998\d{9}$/.test(phone.trim())
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_SELLER_PHONE',
      message:
        'Telefon raqami noto‘g‘ri (+998XXXXXXXXX formatida bo‘lishi kerak)',
    });
  }
}
