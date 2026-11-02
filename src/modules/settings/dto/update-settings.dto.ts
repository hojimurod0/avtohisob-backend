import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class UpdateSettingsDto {
  @ApiPropertyOptional({
    example: '+998901234567',
    description: 'Hisobchi telefoni',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(\+998\d{9})?$/, {
    message:
      'Telefon raqami +998 bilan boshlanishi va 9 ta raqamdan iborat boʻlishi kerak',
  })
  accountant_phone?: string;

  @ApiPropertyOptional({
    example: '123456789',
    description: 'Telegram chat ID',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40, { message: 'Telegram chat ID 40 belgidan oshmasligi kerak' })
  accountant_telegram_chat_id?: string;

  @ApiPropertyOptional({ example: true, description: 'Eslatmalar yoqilganmi' })
  @IsOptional()
  @IsBoolean()
  reminder_enabled?: boolean;

  @ApiPropertyOptional({
    example: '09:00',
    description: 'Eslatma vaqti (HH:mm)',
  })
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'Vaqt formati HH:mm (masalan 09:00) boʻlishi kerak',
  })
  reminder_time?: string;

  @ApiPropertyOptional({
    example: 'Avto Lux Plus',
    description: 'Dilerlik nomi',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Dilerlik nomi 120 belgidan oshmasligi kerak' })
  dealership_name?: string;
}
