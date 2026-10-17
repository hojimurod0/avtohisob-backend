import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString } from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({
    example: 'Azizbek Rahimov',
    description: 'Foydalanuvchi toʻliq ismi',
  })
  @IsOptional()
  @IsString()
  fullName?: string;

  @ApiPropertyOptional({
    example: 'user@example.com',
    description: 'Elektron pochta manzili',
  })
  @IsOptional()
  @IsEmail({}, { message: 'Notoʻgʻri email formati' })
  email?: string;
}
