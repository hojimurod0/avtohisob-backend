import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  PassportStorageService,
  type UploadedImage,
} from '../../common/services/passport-storage.service.js';

/** Rasm faylining nomi (diskda). Mashina o'chirilganda ham shu nom bilan topiladi. */
export const carGalleryFileKey = (photoId: string) => `car-photo-${photoId}`;

/** Bitta mashinaga eng ko'pi bilan shuncha rasm. */
export const CAR_PHOTO_LIMIT = 8;

interface CarPhotoRow {
  id: string;
  carId: string;
  position: number;
  createdAt: Date;
}

/**
 * Mashina rasmlari: ro'yxat, yuklash, ko'rsatish, o'chirish.
 * Fayllar rasm saqlash xizmati orqali diskda (`car-photo-<id>` nomi bilan), bazada — tartib va egasi.
 */
@Injectable()
export class CarPhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PassportStorageService,
  ) {}

  private fileKey(photoId: string): string {
    return carGalleryFileKey(photoId);
  }

  private format(p: CarPhotoRow) {
    return {
      id: p.id,
      car_id: p.carId,
      position: p.position,
      created_at: p.createdAt,
      url: `/api/v1/cars/${p.carId}/photos/${p.id}`,
    };
  }

  /** Mashina shu dilerniki va o'chirilmagan ekanini tekshiradi. */
  private async assertCar(dealershipId: string, carId: string): Promise<void> {
    const car = await this.prisma.car.findFirst({
      where: { id: carId, dealershipId, deletedAt: null },
      select: { id: true },
    });
    if (!car) {
      throw new NotFoundException({
        code: 'CAR_NOT_FOUND',
        message: 'Mashina topilmadi',
      });
    }
  }

  private async findPhoto(dealershipId: string, carId: string, photoId: string) {
    const photo = await this.prisma.carPhoto.findFirst({
      where: { id: photoId, carId, dealershipId },
    });
    if (!photo) {
      throw new NotFoundException({
        code: 'CAR_PHOTO_NOT_FOUND',
        message: 'Rasm topilmadi',
      });
    }
    return photo;
  }

  async list(dealershipId: string, carId: string) {
    await this.assertCar(dealershipId, carId);
    const rows = await this.prisma.carPhoto.findMany({
      where: { carId, dealershipId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((r) => this.format(r));
  }

  async add(dealershipId: string, carId: string, file?: UploadedImage) {
    await this.assertCar(dealershipId, carId);
    this.storage.assertValidImage(file);
    // X-2(b): limit tekshiruvi va yozuv mashina qatori qulfi ostida — bir vaqtda yuklangan rasmlar
    // eski sonni ko'rib limitdan oshib ketmasin (pozitsiya ham takrorlanmasin).
    const photo = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "cars" WHERE id = ${carId} AND dealership_id = ${dealershipId} FOR UPDATE`;
      const existing = await tx.carPhoto.findMany({
        where: { carId, dealershipId },
        select: { position: true },
      });
      if (existing.length >= CAR_PHOTO_LIMIT) {
        throw new UnprocessableEntityException({
          code: 'CAR_PHOTO_LIMIT',
          message: `Bitta mashinaga eng ko'pi bilan ${CAR_PHOTO_LIMIT} ta rasm`,
        });
      }
      const position = existing.reduce(
        (m, p) => Math.max(m, p.position + 1),
        0,
      );
      return tx.carPhoto.create({
        data: { carId, dealershipId, position },
      });
    });
    try {
      await this.storage.save(dealershipId, this.fileKey(photo.id), 'front', file!);
    } catch (err) {
      // Fayl yozilmasa — bazadagi yozuv ham qolmasin.
      await this.prisma.carPhoto.delete({ where: { id: photo.id } });
      throw err;
    }
    return this.format(photo);
  }

  async send(dealershipId: string, carId: string, photoId: string, res: Response) {
    const photo = await this.findPhoto(dealershipId, carId, photoId);
    await this.storage.send(dealershipId, this.fileKey(photo.id), 'front', res);
  }

  async remove(dealershipId: string, carId: string, photoId: string) {
    const photo = await this.findPhoto(dealershipId, carId, photoId);
    await this.prisma.carPhoto.delete({ where: { id: photo.id } });
    await this.storage.remove(dealershipId, this.fileKey(photo.id), 'both');
    return { deleted: true };
  }

  /** Mashina o'chirilganda: uning barcha rasm fayllari ham o'chiriladi. */
  async removeAllForCar(dealershipId: string, carId: string) {
    const rows = await this.prisma.carPhoto.findMany({
      where: { carId, dealershipId },
      select: { id: true },
    });
    await this.prisma.carPhoto.deleteMany({ where: { carId, dealershipId } });
    await Promise.all(
      rows.map((r) =>
        this.storage.remove(dealershipId, this.fileKey(r.id), 'both'),
      ),
    );
  }
}
