import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Min,
} from 'class-validator';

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

  /**
   * M-1: mijozga qaytarilgan summa (shartnoma valyutasida). 0 … jami toʻlangan.
   * Berilmasa — toʻlanganining hammasi qaytarilgan deb olinadi (eski klientlar bilan mos).
   */
  @ApiPropertyOptional({
    example: 6500,
    description:
      'Mijozga qaytarilgan summa (0 … jami toʻlangan). Berilmasa — hammasi qaytarilgan.',
  })
  @IsOptional()
  @IsInt({ message: 'Qaytarilgan summa butun son boʻlishi kerak' })
  @Min(0, { message: 'Qaytarilgan summa manfiy boʻlishi mumkin emas' })
  refund_amount?: number;
}
