import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class LoginDto {
  @ApiProperty({
    example: '+998940090356',
    description: 'Telefon raqam (+998XXXXXXXXX)',
  })
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @Matches(/^\+998\d{9}$/, {
    message:
      'Telefon raqami +998 bilan boshlanishi va 9 ta raqamdan iborat boʻlishi kerak',
  })
  phone!: string;

  @ApiProperty({
    example: '7777',
    description: '4 xonali PIN kod',
  })
  @IsNotEmpty({ message: 'Parol (PIN) kiritilishi shart' })
  @Matches(/^\d{4}$/, {
    message: 'Parol aynan 4 xonali raqam (PIN) boʻlishi kerak',
  })
  password!: string;

  @ApiPropertyOptional({
    description:
      "Shu qurilmada saqlangan refresh token (bo'lsa). Amaldagi token shu raqam akkauntiniki bo'lsa, " +
      "qurilma ishonchli: begona urinishlar tufayli raqam bloklangan bo'lsa ham kira oladi (S-1).",
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  refresh_token?: string;
}
