import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CarBodyType } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateModelDto {
  @ApiProperty({ example: 'Cobalt', description: 'Model nomi' })
  @IsNotEmpty({ message: 'Model nomi kiritilishi shart' })
  @IsString()
  name!: string;

  @ApiPropertyOptional({
    enum: CarBodyType,
    default: CarBodyType.SEDAN,
    description: 'Kuzov turi',
  })
  @IsOptional()
  @IsEnum(CarBodyType, { message: 'Notoʻgʻri kuzov turi' })
  bodyType?: CarBodyType;
}
