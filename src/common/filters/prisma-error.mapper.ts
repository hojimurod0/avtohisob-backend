import { HttpStatus } from '@nestjs/common';

/** Foydalanuvchiga ko'rsatiladigan javob: holat, kod va xabar. */
export interface MappedError {
  status: number;
  code: string;
  message: string;
}

/**
 * Prisma'ning ma'lum xatolari (bir vaqtdagi so'rovlar poygasi va h.k.) 500 emas, tushunarli javob bo'lsin.
 * P2002 — unique cheklov buzildi (masalan, bir xil kalit bilan parallel yozuv) → 409.
 * P2025 — yozuv topilmadi (orada o'chirilgan) → 404.
 * Boshqa xatolar `null` — umumiy 500 sifatida qoladi.
 */
export function mapPrismaError(exception: unknown): MappedError | null {
  if (!exception || typeof exception !== 'object') return null;
  const { name, code } = exception as { name?: unknown; code?: unknown };
  if (name !== 'PrismaClientKnownRequestError' || typeof code !== 'string') {
    return null;
  }

  if (code === 'P2002') {
    return {
      status: HttpStatus.CONFLICT,
      code: 'CONFLICT',
      message: 'Bunday maʼlumot allaqachon mavjud',
    };
  }
  if (code === 'P2025') {
    return {
      status: HttpStatus.NOT_FOUND,
      code: 'NOT_FOUND',
      message: 'Maʼlumot topilmadi',
    };
  }
  return null;
}
