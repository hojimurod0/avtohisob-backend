import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Length, Matches } from 'class-validator';

export class VerifyOtpDto {
  @ApiProperty({
    example: '+998901234567',
    description: 'Foydalanuvchi telefon raqami',
  })
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @IsString()
  @Matches(/^\+?998[0-9]{9}$/, {
    message: 'Telefon raqam notoʻgʻri formatda (+998901234567)',
  })
  phone!: string;

  @ApiProperty({
    example: '123456',
    description: 'SMS orqali yuborilgan 6 xonali OTP kodi',
  })
  @IsNotEmpty({ message: 'Tasdiqlash kodi kiritilishi shart' })
  @IsString()
  @Length(4, 6, { message: 'Tasdiqlash kodi 4-6 xonali boʻlishi kerak' })
  code!: string;
}
