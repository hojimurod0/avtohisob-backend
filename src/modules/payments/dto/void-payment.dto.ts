import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Length } from 'class-validator';

export class VoidPaymentDto {
  @ApiProperty({
    example: 'Xato kiritilgan summa',
    description: 'Toʻlovni bekor qilish sababi',
  })
  @IsNotEmpty({ message: 'Bekor qilish sababi kiritilishi shart' })
  @IsString()
  @Length(3, 200, {
    message: 'Sabab 3 dan 200 gacha belgidan iborat boʻlishi kerak',
  })
  reason!: string;
}
