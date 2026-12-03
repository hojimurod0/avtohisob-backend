import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Response } from 'express';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import type {
  PassportSide,
  PassportStorageService,
  UploadedImage,
} from '../../common/services/passport-storage.service.js';
import { getTashkentToday } from '../../common/helpers/tashkent-date.helper.js';
import {
  formatPaymentItem,
  validatePassportNumber,
  validatePassportPinfl,
} from '../../common/helpers/format.helper.js';
import type { UpdatePassportDto } from './dto/update-passport.dto.js';
import { formatSale } from './sales-format.js';

/** Xaridor pasporti bilan ishlash uchun vositalar (SalesService beradi). */
export type PassportContext = {
  prisma: PrismaService;
  summaryService: SaleSummaryService;
  storage: PassportStorageService;
};

export async function findSaleOrThrow(
  prisma: PrismaService,
  dealershipId: string,
  id: string,
) {
  const sale = await prisma.sale.findFirst({
    where: { id, dealershipId },
  });

  if (!sale) {
    throw new NotFoundException({
      code: 'SALE_NOT_FOUND',
      message: 'Ma‘lumot topilmadi',
    });
  }

  return sale;
}

export async function updatePassport(
  { prisma, summaryService }: PassportContext,
  dealershipId: string,
  id: string,
  dto: UpdatePassportDto,
) {
  const sale = await prisma.sale.findFirst({
    where: { id, dealershipId },
    include: {
      car: true,
      payments: { orderBy: { createdAt: 'desc' } },
      schedules: { orderBy: { number: 'asc' } },
    },
  });

  if (!sale) {
    throw new NotFoundException({
      code: 'SALE_NOT_FOUND',
      message: 'Ma‘lumot topilmadi',
    });
  }

  const data: Prisma.SaleUpdateInput = {};

  if (dto.passport_number !== undefined) {
    data.passportNumber = validatePassportNumber(dto.passport_number);
  }

  if (dto.passport_pinfl !== undefined) {
    data.passportPinfl = validatePassportPinfl(dto.passport_pinfl);
  }

  const updated = await prisma.sale.update({
    where: { id },
    data,
    include: {
      car: true,
      payments: { orderBy: { createdAt: 'desc' } },
      schedules: { orderBy: { number: 'asc' } },
    },
  });

  const today = getTashkentToday();
  const summary = summaryService.calculateSaleSummary(
    updated,
    updated.payments,
    today,
  );

  return formatSale(updated, summary, updated.payments.map(formatPaymentItem));
}

export async function uploadPassportPhoto(
  { prisma, storage }: PassportContext,
  dealershipId: string,
  id: string,
  file: UploadedImage | undefined,
  side: PassportSide = 'front',
) {
  storage.assertValidImage(file);
  const sale = await findSaleOrThrow(prisma, dealershipId, id);

  if (String(sale.status).toUpperCase() === 'CANCELLED') {
    throw new ConflictException({
      code: 'SALE_ALREADY_CANCELLED',
      message: "Bekor qilingan sotuvga rasm yuklab bo'lmaydi",
    });
  }

  await storage.save(dealershipId, id, side, file!);

  const url = `/sales/${id}/${side === 'back' ? 'passport-photo-back' : 'passport-photo'}`;
  await prisma.sale.update({
    where: { id },
    data: side === 'back' ? { passportPhotoBack: url } : { passportPhoto: url },
  });

  return side === 'back'
    ? { passport_photo_back: url }
    : { passport_photo: url };
}

export async function getPassportPhoto(
  { prisma, storage }: PassportContext,
  dealershipId: string,
  id: string,
  side: PassportSide,
  res: Response,
) {
  const sale = await findSaleOrThrow(prisma, dealershipId, id);
  const url = side === 'back' ? sale.passportPhotoBack : sale.passportPhoto;

  if (!url) {
    throw new NotFoundException({
      code: 'PASSPORT_PHOTO_NOT_FOUND',
      message: 'Pasport rasmi topilmadi',
    });
  }

  await storage.send(dealershipId, id, side, res);
}
