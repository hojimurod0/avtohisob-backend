import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { InquiryType } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateInquiryDto {
  @ApiProperty({ example: 'car-uuid', description: 'Avtomobil eʼloni ID si' })
  @IsNotEmpty({ message: 'Avtomobil eʼloni koʻrsatilishi shart' })
  @IsString()
  listingId!: string;

  @ApiProperty({ example: 'Otabek Mirzayev', description: 'Mijoz ismi' })
  @IsNotEmpty({ message: 'Ism kiritilishi shart' })
  @IsString()
  name!: string;

  @ApiProperty({ example: '+998901234567', description: 'Aloqa telefoni' })
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @IsString()
  phone!: string;

  @ApiPropertyOptional({
    example: 'Avtomobilni koʻrib chiqish va test-drayv qilish mumkinmi?',
    description: 'Xabar / qoʻshimcha savollar',
  })
  @IsOptional()
  @IsString()
  message?: string;

  @ApiPropertyOptional({
    enum: InquiryType,
    default: InquiryType.GENERAL,
    description: 'Murojaat turi (GENERAL, TEST_DRIVE, PRICE_OFFER)',
  })
  @IsOptional()
  @IsEnum(InquiryType)
  type?: InquiryType;

  @ApiPropertyOptional({
    example: '2026-10-25T14:00:00Z',
    description: 'Test-drayv uchun kutilayotgan sana va vaqt',
  })
  @IsOptional()
  @IsDateString()
  testDriveDate?: string;
}
