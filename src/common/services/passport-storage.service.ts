import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import * as fs from 'fs';
import { join, resolve } from 'path';
import type { Response } from 'express';
import { detectImageMime } from '../helpers/format.helper.js';

export type PassportSide = 'front' | 'back';

export interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

export const PASSPORT_MAX_BYTES = 8 * 1024 * 1024;

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * Pasport rasmlarini diskda saqlash, topish, berish va o'chirish (mashina sotuvchisi va sotuv xaridori uchun yagona joy).
 * Fayl nomi: `<key>.<ext>` (old tomon) yoki `<key>_back.<ext>` (orqa tomon), `<UPLOAD_DIR>/<dealershipId>/` ichida.
 */
@Injectable()
export class PassportStorageService {
  private readonly logger = new Logger(PassportStorageService.name);

  /** UPLOAD_DIR nisbiy bo'lsa ham absolute yo'lga aylantiriladi — `res.sendFile` faqat absolute yo'l qabul qiladi. */
  private get baseDir(): string {
    return resolve(process.env.UPLOAD_DIR || join('storage', 'passports'));
  }

  private dirOf(dealershipId: string): string {
    const dir = join(this.baseDir, dealershipId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private prefixOf(key: string, side: PassportSide): string {
    return side === 'back' ? `${key}_back.` : `${key}.`;
  }

  private findFile(
    dealershipId: string,
    key: string,
    side: PassportSide,
  ): string | null {
    const dir = this.dirOf(dealershipId);
    const prefix = this.prefixOf(key, side);
    const name = fs.readdirSync(dir).find((f) => f.startsWith(prefix));
    return name ? join(dir, name) : null;
  }

  /** Fayl turini klient yuborgan MIME ga emas, birinchi baytlarga qarab tekshiradi. */
  assertValidImage(file?: UploadedImage): keyof typeof EXT_BY_MIME {
    const mime = file ? detectImageMime(file.buffer) : null;
    if (!file || !mime || file.size > PASSPORT_MAX_BYTES) {
      throw new UnprocessableEntityException({
        code: 'INVALID_PASSPORT_PHOTO',
        message: "Rasm JPG/PNG/WebP formatda va 8 MB dan kichik bo'lishi kerak",
      });
    }
    return mime;
  }

  /** Eski rasmni o'chirib, yangisini yozadi. Avval `assertValidImage` chaqirilgan bo'lishi kerak. */
  save(
    dealershipId: string,
    key: string,
    side: PassportSide,
    file: UploadedImage,
  ): void {
    const ext = EXT_BY_MIME[this.assertValidImage(file)];
    this.remove(dealershipId, key, side);
    fs.writeFileSync(
      join(this.dirOf(dealershipId), `${this.prefixOf(key, side)}${ext}`),
      file.buffer,
    );
  }

  remove(
    dealershipId: string,
    key: string,
    side: PassportSide | 'both' = 'both',
  ): void {
    const sides: PassportSide[] = side === 'both' ? ['front', 'back'] : [side];
    try {
      for (const s of sides) {
        const file = this.findFile(dealershipId, key, s);
        if (file) fs.unlinkSync(file);
      }
    } catch (err: any) {
      this.logger.warn(`Pasport rasmini o'chirib bo'lmadi: ${err.message}`);
    }
  }

  /** Rasmni javob sifatida yuboradi; topilmasa 404. */
  send(
    dealershipId: string,
    key: string,
    side: PassportSide,
    res: Response,
  ): void {
    const file = this.findFile(dealershipId, key, side);
    if (!file) {
      throw new NotFoundException({
        code: 'PASSPORT_PHOTO_NOT_FOUND',
        message: 'Pasport rasmi topilmadi',
      });
    }

    const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase();
    res.setHeader('Content-Type', MIME_BY_EXT[ext] ?? 'image/jpeg');
    // Rasm qayta yuklanganda eskisi keshdan ko'rinib qolmasin (ETag orqali 304 baribir ishlaydi).
    res.setHeader('Cache-Control', 'private, no-cache');
    res.sendFile(file);
  }
}
