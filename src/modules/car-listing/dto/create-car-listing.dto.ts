import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CarCondition,
  DriveType,
  FuelType,
  Transmission,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateCarListingDto {
  @ApiProperty({ example: 'brand-uuid', description: 'Marka ID si' })
  @IsNotEmpty({ message: 'Marka tanlanishi shart' })
  @IsString()
  brandId!: string;

  @ApiProperty({ example: 'model-uuid', description: 'Model ID si' })
  @IsNotEmpty({ message: 'Model tanlanishi shart' })
  @IsString()
  modelId!: string;

  @ApiProperty({
    example: 'Chevrolet Cobalt 4-pozitsiya avtomat ideal holatda',
    description: 'Eʼlon sarlavhasi',
  })
  @IsNotEmpty({ message: 'Sarlavha kiritilishi shart' })
  @IsString()
  title!: string;

  @ApiPropertyOptional({ example: 'KL1TA52...', description: 'VIN kodi' })
  @IsOptional()
  @IsString()
  vin?: string;

  @ApiProperty({ example: 2023, description: 'Ishlab chiqarilgan yili' })
  @IsNotEmpty({ message: 'Yili kiritilishi shart' })
  @Type(() => Number)
  @IsInt()
  @Min(1970)
  year!: number;

  @ApiProperty({ example: 25000, description: 'Yurgan masofasi (km)' })
  @IsNotEmpty({ message: 'Probeg kiritilishi shart' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  mileage!: number;

  @ApiProperty({ example: 12500, description: 'Narxi' })
  @IsNotEmpty({ message: 'Narx kiritilishi shart' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price!: number;

  @ApiPropertyOptional({ example: 'USD', default: 'USD', description: 'Valyuta' })
  @IsOptional()
  @IsString()
  currency?: string = 'USD';

  @ApiProperty({ example: 'Oq (White)', description: 'Avtomobil rangi' })
  @IsNotEmpty({ message: 'Rangi kiritilishi shart' })
  @IsString()
  color!: string;

  @ApiProperty({
    enum: FuelType,
    example: FuelType.PETROL,
    description: 'Yoqilgʻi turi',
  })
  @IsNotEmpty()
  @IsEnum(FuelType)
  fuelType!: FuelType;

  @ApiProperty({
    enum: Transmission,
    example: Transmission.AUTOMATIC,
    description: 'Uzatmalar qutisi',
  })
  @IsNotEmpty()
  @IsEnum(Transmission)
  transmission!: Transmission;

  @ApiPropertyOptional({
    enum: DriveType,
    example: DriveType.FWD,
    description: 'Tortuvchi gʻildiraklar',
  })
  @IsOptional()
  @IsEnum(DriveType)
  driveType?: DriveType;

  @ApiProperty({
    enum: CarCondition,
    example: CarCondition.USED,
    description: 'Holati (NEW yoki USED)',
  })
  @IsNotEmpty()
  @IsEnum(CarCondition)
  condition!: CarCondition;

  @ApiProperty({ example: 'Toshkent', description: 'Shahar' })
  @IsNotEmpty({ message: 'Shahar kiritilishi shart' })
  @IsString()
  city!: string;

  @ApiPropertyOptional({
    example: 'Moshina oʻzimniki, bir qoʻl haydalgan, kraskasi toza.',
    description: 'Qoʻshimcha tavsif',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    example: ['Konditsioner', 'Charm salon', 'Lyuk', 'Kamera 360', 'ABS'],
    description: 'Qulayliklar va qoʻshimcha opsiyalar',
  })
  @IsOptional()
  @IsArray()
  features?: string[];
}
