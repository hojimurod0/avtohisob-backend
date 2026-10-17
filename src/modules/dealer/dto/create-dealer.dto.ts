import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateDealerDto {
  @ApiProperty({
    example: 'AutoCity Tashkent',
    description: 'Avtosalon yoki dilerlik markazi nomi',
  })
  @IsNotEmpty({ message: 'Diler nomi kiritilishi shart' })
  @IsString()
  name!: string;

  @ApiPropertyOptional({
    example: 'Toshkentdagi eng yirik yangi va minilgan avtomobillar saloni',
    description: 'Dilerlik tavsifi',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({
    example: '+998712001122',
    description: 'Aloqa telefon raqami',
  })
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @IsString()
  phone!: string;

  @ApiPropertyOptional({
    example: 'contact@autocity.uz',
    description: 'Elektron pochta',
  })
  @IsOptional()
  @IsEmail({}, { message: 'Notoʻgʻri email formati' })
  email?: string;

  @ApiPropertyOptional({
    example: 'https://autocity.uz',
    description: 'Rasmiy veb-sayt',
  })
  @IsOptional()
  @IsString()
  website?: string;

  @ApiProperty({
    example: 'Toshkent',
    description: 'Shahar / viloyat',
  })
  @IsNotEmpty({ message: 'Shahar kiritilishi shart' })
  @IsString()
  city!: string;

  @ApiProperty({
    example: 'Chilonzor tumani, Bunyodkor koʻchasi 45-uy',
    description: 'Aniq manzil',
  })
  @IsNotEmpty({ message: 'Manzil kiritilishi shart' })
  @IsString()
  address!: string;

  @ApiPropertyOptional({ example: 41.2995, description: 'Kenglik (Latitude)' })
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @ApiPropertyOptional({ example: 69.2401, description: 'Uzunlik (Longitude)' })
  @IsOptional()
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional({ description: 'Logo URL' })
  @IsOptional()
  @IsString()
  logo?: string;

  @ApiPropertyOptional({ description: 'Banner URL' })
  @IsOptional()
  @IsString()
  banner?: string;
}
