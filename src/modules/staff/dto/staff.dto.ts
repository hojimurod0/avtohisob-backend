import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const PIN_MESSAGE = 'PIN aynan 4 xonali raqam boʻlishi kerak';

export class CreateStaffDto {
  @ApiProperty({ example: 'Alisher', description: 'Xodim ismi' })
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'Ism 2 dan 80 gacha belgidan iborat boʻlishi kerak' })
  name!: string;

  @ApiProperty({ example: '+998901112233', description: 'Telefon (login), butun tizimda yagona' })
  @Transform(trim)
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @Matches(/^\+998\d{9}$/, {
    message: 'Telefon raqami +998XXXXXXXXX formatida boʻlishi kerak',
  })
  phone!: string;

  @ApiProperty({ example: '1234', description: '4 xonali PIN' })
  @Matches(/^\d{4}$/, { message: PIN_MESSAGE })
  pin!: string;

  @ApiPropertyOptional({ example: 'Menejer', description: 'Lavozim (faqat matn)' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60, { message: 'Lavozim 60 belgidan oshmasin' })
  position?: string;
}

export class UpdateStaffDto {
  @ApiPropertyOptional({ example: 'Alisher' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'Ism 2 dan 80 gacha belgidan iborat boʻlishi kerak' })
  name?: string;

  @ApiPropertyOptional({ example: 'Sotuvchi' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60, { message: 'Lavozim 60 belgidan oshmasin' })
  position?: string;

  @ApiPropertyOptional({ example: false, description: 'false — bloklash, true — faollashtirish' })
  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class ResetStaffPinDto {
  @ApiProperty({ example: '4321', description: 'Yangi 4 xonali PIN' })
  @Matches(/^\d{4}$/, { message: PIN_MESSAGE })
  pin!: string;
}
