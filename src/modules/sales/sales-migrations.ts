import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { isCalendarDate } from '../../common/decorators/calendar-date.decorator.js';
import {
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';

// Eski izohlarni (pasport, avvalgi sotuv) yangi maydonlarga ko'chirish: bir martalik ta'mirlash ishlari.


export async function migratePassportNotes(
  prisma: PrismaService,
  dealershipId?: string,
) {
  const where: Prisma.SaleWhereInput = {
    note: {
      contains: '[[PASPORT',
    },
  };

  if (dealershipId) {
    where.dealershipId = dealershipId;
  }

  const sales = await prisma.sale.findMany({ where });
  const passportRegex = /\[\[PASPORT\s*([A-Za-z0-9]+)\s*;\s*([0-9]+)\s*\]\]/;
  let updatedCount = 0;

  for (const sale of sales) {
    const match = sale.note?.match(passportRegex);
    if (!match) continue;

    const passportNumber = match[1].replace(/\s+/g, '').toUpperCase();
    const passportPinfl = match[2].trim();
    const cleanedNote = (sale.note || '')
      .replace(passportRegex, '')
      .replace(/^\s*\n|\n\s*$/g, '')
      .trim();

    await prisma.sale.update({
      where: { id: sale.id },
      data: {
        passportNumber,
        passportPinfl,
        note: cleanedNote,
      },
    });
    updatedCount++;
  }

  return {
    found: sales.length,
    migrated: updatedCount,
  };
}

/**
 * POST /sales/migrate-legacy - Eski izohlardagi [[AVVALGI]] va [[JADVAL ...]] larni ko'chirish
 */
export async function migrateLegacyNotes(
  prisma: PrismaService,
  dealershipId?: string,
) {
  const where: Prisma.SaleWhereInput = {};
  if (dealershipId) where.dealershipId = dealershipId;

  const sales = await prisma.sale.findMany({
    where: {
      ...where,
      OR: [
        { note: { contains: '[[AVVALGI]]' } },
        { note: { contains: '[[JADVAL' } },
      ],
    },
    include: {
      schedules: true,
    },
  });

  let migratedCount = 0;
  const details: Array<{
    sale_id: string;
    is_legacy: boolean;
    schedule_created: boolean;
  }> = [];

  for (const sale of sales) {
    let note = sale.note || '';
    let isLegacy = sale.isLegacy;
    let scheduleCreated = false;

    if (note.includes('[[AVVALGI]]')) {
      isLegacy = true;
      note = note.replace(/\[\[AVVALGI\]\]/gi, '');
    }

    const jadvalMatch = note.match(/\[\[JADVAL\s+([^\]]+)\]\]/i);
    if (jadvalMatch) {
      const rowsStr = jadvalMatch[1].trim();
      const parts = rowsStr
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);

      if (sale.schedules.length === 0 && parts.length > 0) {
        const scheduleData: Prisma.SaleScheduleCreateManyInput[] = [];
        for (let i = 0; i < parts.length; i++) {
          const [dStr, aStr] = parts[i].split(':');
          const day = dStr?.trim() ?? '';
          const amount = Number(aStr?.trim());
          // Buzilgan qator (noto'g'ri sana yoki summa) o'tkazib yuboriladi — butun ko'chirish to'xtab qolmasin.
          if (isCalendarDate(day) && Number.isSafeInteger(amount) && amount > 0) {
            scheduleData.push({
              saleId: sale.id,
              number: i + 1,
              dueDate: parseDateString(day),
              amount: BigInt(amount),
            });
          }
        }

        if (scheduleData.length > 0) {
          await prisma.saleSchedule.createMany({
            data: scheduleData,
          });
          scheduleCreated = true;
          isLegacy = true;
        }
      }

      note = note.replace(/\[\[JADVAL\s+[^\]]+\]\]/gi, '');
    }

    const cleanNote = note.trim();
    await prisma.sale.update({
      where: { id: sale.id },
      data: {
        isLegacy,
        note: cleanNote,
      },
    });

    migratedCount++;
    details.push({
      sale_id: sale.id,
      is_legacy: isLegacy,
      schedule_created: scheduleCreated,
    });
  }

  return {
    found: sales.length,
    migrated: migratedCount,
    details,
  };
}
