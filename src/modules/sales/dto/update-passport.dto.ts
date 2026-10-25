import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class UpdatePassportDto {
  @ApiPropertyOptional({
    example: 'AD1234567',
    description: 'Pasport / ID-karta raqami (2 ta harf, 7 ta raqam)',
  })
  @IsOptional()
  @IsString()
  passport_number?: string;

  @ApiPropertyOptional({
    example: '50208037340059',
    description: 'JShShIR (14 ta raqam)',
  })
  @IsOptional()
  @IsString()
  passport_pinfl?: string;
}
