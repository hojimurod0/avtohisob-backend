import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({
    example: '+998901234567',
    description: 'Telefon raqam',
  })
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @IsString()
  @Matches(/^\+?998[0-9]{9}$/, {
    message: 'Telefon raqam notoʻgʻri formatda (+998901234567)',
  })
  phone!: string;

  @ApiProperty({
    example: 'StrongPassword123!',
    description: 'Foydalanuvchi paroli (kamida 6 ta belgi)',
  })
  @IsNotEmpty({ message: 'Parol kiritilishi shart' })
  @IsString()
  @MinLength(6, { message: 'Parol kamida 6 belgidan iborat boʻlishi kerak' })
  password!: string;

  @ApiPropertyOptional({
    example: 'Azizbek Rahimov',
    description: 'Foydalanuvchining toʻliq ismi',
  })
  @IsOptional()
  @IsString()
  fullName?: string;

  @ApiPropertyOptional({
    enum: UserRole,
    default: UserRole.BUYER,
    description: 'Foydalanuvchi roli (BUYER yoki DEALER)',
  })
  @IsOptional()
  @IsEnum(UserRole, { message: 'Notoʻgʻri foydalanuvchi roli tanlandi' })
  role?: UserRole;
}
