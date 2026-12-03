import { ApiProperty } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../common/decorators/calendar-date.decorator.js';
import { IsInt, IsNotEmpty, IsString, Matches, MaxLength, Min } from 'class-validator';

export class CreateExpenseDto {
  @ApiProperty({ example: '2026-11-09', description: 'Xarajat sanasi (YYYY-MM-DD)' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Sana YYYY-MM-DD formatida bo‘lishi kerak' })
  @IsCalendarDate()
  date!: string;

  @ApiProperty({ example: 'Mashina olingan narxi', description: 'Xarajat nomi' })
  @IsString()
  @IsNotEmpty({ message: 'Xarajat nomini kiriting' })
  @MaxLength(80)
  title!: string;

  @ApiProperty({ example: 120000, description: 'Summa (dollarda, butun son)' })
  @IsInt({ message: 'Summa butun son bo‘lishi kerak' })
  @Min(1, { message: 'Summa 0 dan katta bo‘lishi kerak' })
  amount!: number;
}
