import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { IsMoney } from '../../../common/decorators/money.decorator.js';

export class CreateExpenseDto {
  @ApiProperty({
    example: '2026-10-17',
    description: 'Xarajat sanasi (YYYY-MM-DD)',
  })
  @IsNotEmpty({ message: 'Sana kiritilishi shart' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Sana formati YYYY-MM-DD bo‘lishi kerak',
  })
  date!: string;

  @ApiProperty({ example: 'Moy almashtirish', description: 'Xarajat nomi' })
  @IsNotEmpty({ message: 'Xarajat nomi kiritilishi shart' })
  @IsString()
  @MaxLength(120, { message: 'Xarajat nomi 120 belgidan oshmasin' })
  title!: string;

  @ApiProperty({ example: 150, description: 'Summa ($)' })
  @IsNotEmpty({ message: 'Summa kiritilishi shart' })
  @IsMoney(1)
  amount!: number;
}
