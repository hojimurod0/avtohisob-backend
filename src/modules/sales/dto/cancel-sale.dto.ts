import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Length } from 'class-validator';

export class CancelSaleDto {
  @ApiProperty({
    example: 'Mijoz qaytardi',
    description: 'Sotuvni bekor qilish sababi',
  })
  @IsNotEmpty({ message: 'Bekor qilish sababi kiritilishi shart' })
  @IsString()
  @Length(3, 255, {
    message: 'Sabab kamida 3 ta belgidan iborat boʻlishi kerak',
  })
  reason!: string;
}
