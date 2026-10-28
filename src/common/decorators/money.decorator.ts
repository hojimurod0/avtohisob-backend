import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export const MAX_MONEY = 1_000_000_000;

export function IsMoney(min = 0) {
  return applyDecorators(
    Type(() => Number),
    IsInt({ message: 'Summa butun son (dollar) boʻlishi kerak' }),
    Min(min, {
      message:
        min > 0
          ? `Summa ${min} dan kam boʻlmasligi kerak`
          : 'Summa manfiy boʻlmasligi kerak',
    }),
    Max(MAX_MONEY, { message: 'Summa juda katta' }),
  );
}
