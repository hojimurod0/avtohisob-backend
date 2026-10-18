import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateCarDto {
  @ApiProperty({ example: 'Kia K5 GT-Line', description: 'Mashina modeli' })
  @IsNotEmpty({ message: 'Model nomi kiritilishi shart' })
  @IsString()
  model!: string;

  @ApiProperty({ example: 2023, description: 'Ishlab chiqarilgan yili' })
  @IsNotEmpty({ message: 'Yili kiritilishi shart' })
  @Type(() => Number)
  @IsInt({ message: 'Yil butun son boʻlishi kerak' })
  @Min(1950, { message: 'Yil 1950 dan kichik boʻlmasligi kerak' })
  @Max(new Date().getFullYear() + 1, { message: 'Kelgusi yildan katta boʻlmasligi kerak' })
  year!: number;

  @ApiProperty({ example: '01 K 505 KK', description: 'Davlat raqami' })
  @IsNotEmpty({ message: 'Davlat raqami kiritilishi shart' })
  @IsString()
  plate!: string;

  @ApiProperty({ example: 310000000, description: 'Sotish narxi (soʻm)', required: false })
  @IsOptional()
  @Type(() => Number)
  price?: number;
}
