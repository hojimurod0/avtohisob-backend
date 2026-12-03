import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../common/decorators/calendar-date.decorator.js';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateOverheadDto {
  @ApiProperty({ example: '2026-11-05', description: 'Sana (YYYY-MM-DD)' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Sana YYYY-MM-DD formatida bo‘lishi kerak',
  })
  @IsCalendarDate()
  date!: string;

  @ApiProperty({ example: 'Ijara', description: 'Xarajat turi' })
  @IsString()
  @IsNotEmpty({ message: 'Xarajat turini kiriting' })
  @MaxLength(60)
  category!: string;

  @ApiPropertyOptional({ example: 'Avtosalon maydoni', description: 'Izoh' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  @ApiProperty({ example: 200, description: 'Summa (dollarda, butun son)' })
  @IsInt({ message: 'Summa butun son bo‘lishi kerak' })
  @Min(1, { message: 'Summa 0 dan katta bo‘lishi kerak' })
  amount!: number;
}
