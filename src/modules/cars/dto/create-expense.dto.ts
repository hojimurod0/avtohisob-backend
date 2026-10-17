import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsString, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateExpenseDto {
  @ApiProperty({ example: '2026-10-17', description: 'Xarajat sanasi (YYYY-MM-DD)' })
  @IsNotEmpty({ message: 'Sana kiritilishi shart' })
  @IsString()
  date!: string;

  @ApiProperty({ example: 'Moy almashtirish', description: 'Xarajat nomi' })
  @IsNotEmpty({ message: 'Xarajat nomi kiritilishi shart' })
  @IsString()
  title!: string;

  @ApiProperty({ example: 450000, description: 'Summa (soʻm)' })
  @IsNotEmpty({ message: 'Summa kiritilishi shart' })
  @Type(() => Number)
  @IsNumber()
  @Min(1, { message: 'Summa 0 dan katta boʻlishi kerak' })
  amount!: number;
}
