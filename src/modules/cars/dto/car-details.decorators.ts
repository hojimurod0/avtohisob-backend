import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Mashina rangi: erkin matn, trim qilinadi, ≤30 belgi (DB: VARCHAR(30), default ''). */
export const CAR_COLOR_MAX = 30;
/** Probeg (km): 0…2 000 000, kiritilmasa null. */
export const CAR_MILEAGE_MAX = 2_000_000;

/** `color` — ixtiyoriy; bo'sh joylar kesiladi, 30 belgidan oshmasin. */
export function IsCarColor() {
  return applyDecorators(
    ApiPropertyOptional({
      example: 'Oq',
      description: 'Rangi (ixtiyoriy, ≤30 belgi)',
      maxLength: CAR_COLOR_MAX,
    }),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
    IsOptional(),
    IsString({ message: 'Rang matn boʻlishi kerak' }),
    MaxLength(CAR_COLOR_MAX, {
      message: `Rang ${CAR_COLOR_MAX} belgidan oshmasligi kerak`,
    }),
  );
}

/**
 * `mileage` — ixtiyoriy butun son (km). `""`/`null` → null (probeg o'chiriladi / kiritilmagan);
 * raqamli matn ("120000") songa aylanadi. Asl qiymat `obj[key]` dan olinadi — implicit conversion
 * `""` ni 0 ga aylantirib yubormasin.
 */
export function IsCarMileage() {
  return applyDecorators(
    ApiPropertyOptional({
      example: 120000,
      description: 'Probeg, km (ixtiyoriy, 0…2 000 000; yoʻq boʻlsa null)',
      type: Number,
      nullable: true,
      minimum: 0,
      maximum: CAR_MILEAGE_MAX,
    }),
    Transform(
      ({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
        const raw = obj[key];
        if (raw === '' || raw === null) return null;
        if (typeof raw === 'string') {
          const t = raw.trim();
          return /^\d+$/.test(t) ? Number(t) : raw;
        }
        return raw;
      },
    ),
    IsOptional(),
    IsInt({ message: 'Probeg butun son (km) boʻlishi kerak' }),
    Min(0, { message: 'Probeg manfiy boʻlmasligi kerak' }),
    Max(CAR_MILEAGE_MAX, {
      message: 'Probeg 2 000 000 km dan oshmasligi kerak',
    }),
  );
}
