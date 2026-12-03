import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { access, mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import type { Response } from 'express';
import { detectImageMime } from '../helpers/format.helper.js';
import { privateUploadDir } from '../helpers/upload-paths.helper.js';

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
    return privateUploadDir();
  }

  private async dirOf(dealershipId: string): Promise<string> {
    const dir = join(this.baseDir, dealershipId);
    await mkdir(dir, { recursive: true });
    return dir;
  }

  private prefixOf(key: string, side: PassportSide): string {
    return side === 'back' ? `${key}_back.` : `${key}.`;
  }

  /**
   * Rasm faylini topadi: faqat 3 ta aniq nom (jpg/png/webp) tekshiriladi. Avval papka butunlay o'qilardi
   * (readdirSync) — minglab rasmli dilerda har so'rov event loop'ni to'xtatib qo'yardi. Papka yaratilmaydi.
   * P-8: barcha disk amallari asinxron (`fs/promises`) — 8 MB yozish/o'chirish boshqa so'rovlarni to'xtatmaydi.
   */
  private async findFile(
    dealershipId: string,
    key: string,
    side: PassportSide,
  ): Promise<string | null> {
    const dir = join(this.baseDir, dealershipId);
    const prefix = this.prefixOf(key, side);
    for (const ext of Object.values(EXT_BY_MIME)) {
      const file = join(dir, `${prefix}${ext}`);
      try {
        await access(file);
        return file;
      } catch {
        // yo'q — keyingi kengaytma
      }
    }
    return null;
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
  async save(
    dealershipId: string,
    key: string,
    side: PassportSide,
    file: UploadedImage,
  ): Promise<void> {
    const ext = EXT_BY_MIME[this.assertValidImage(file)];
    await this.remove(dealershipId, key, side);
    await writeFile(
      join(await this.dirOf(dealershipId), `${this.prefixOf(key, side)}${ext}`),
      file.buffer,
    );
  }

  /** Xatoni tashlamaydi (faqat log) — fayl o'chmasa ham asosiy amal davom etadi. */
  async remove(
    dealershipId: string,
    key: string,
    side: PassportSide | 'both' = 'both',
  ): Promise<void> {
    const sides: PassportSide[] = side === 'both' ? ['front', 'back'] : [side];
    try {
      for (const s of sides) {
        const file = await this.findFile(dealershipId, key, s);
        if (file) await unlink(file);
      }
    } catch (err: any) {
      this.logger.warn(`Pasport rasmini o'chirib bo'lmadi: ${err.message}`);
    }
  }

  /** Rasmni javob sifatida yuboradi; topilmasa 404. */
  async send(
    dealershipId: string,
    key: string,
    side: PassportSide,
    res: Response,
  ): Promise<void> {
    const file = await this.findFile(dealershipId, key, side);
    if (!file) {
      throw new NotFoundException({
        code: 'PASSPORT_PHOTO_NOT_FOUND',
        message: 'Pasport rasmi topilmadi',
      });
    }

    const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase();
    res.setHeader('Content-Type', MIME_BY_EXT[ext] ?? 'image/jpeg');
    // X-2: faqat sarlavha baytlari tekshiriladi (polyglot fayl bo'lishi mumkin) — brauzer turini taxmin
    // qilmasin va fayl to'g'ridan-to'g'ri ochilsa ham skript ishlamasin. helmet'ga tayanmasdan shu yerda.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    // Rasm qayta yuklanganda eskisi keshdan ko'rinib qolmasin (ETag orqali 304 baribir ishlaydi).
    res.setHeader('Cache-Control', 'private, no-cache');
    res.sendFile(file);
  }
}
