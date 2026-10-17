import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateBrandDto {
  @ApiProperty({ example: 'Chevrolet', description: 'Avtomobil markasi nomi' })
  @IsNotEmpty({ message: 'Marka nomi kiritilishi shart' })
  @IsString()
  name!: string;

  @ApiPropertyOptional({
    example: 'https://example.com/chevrolet-logo.png',
    description: 'Marka logotipi URL manzili',
  })
  @IsOptional()
  @IsString()
  logo?: string;
}
