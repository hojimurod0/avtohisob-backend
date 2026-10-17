import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class RegisterDeviceDto {
  @ApiProperty({
    example: 'fcm_token_sample_123456789',
    description: 'FCM push qurilma tokeni',
  })
  @IsString()
  @IsNotEmpty({ message: 'Token boʻsh boʻlmasligi kerak' })
  token!: string;

  @ApiPropertyOptional({
    example: 'android',
    enum: ['android', 'ios'],
    description: 'Qurilma platformasi',
  })
  @IsOptional()
  @IsEnum(['android', 'ios'], {
    message: 'Platform faqat android yoki ios boʻlishi kerak',
  })
  platform?: 'android' | 'ios';

  @ApiPropertyOptional({
    example: '1.0.0',
    description: 'Ilova versiyasi',
  })
  @IsOptional()
  @IsString()
  app_version?: string;
}
