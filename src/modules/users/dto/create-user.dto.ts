import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, Length, IsOptional } from 'class-validator';

export class CreateUserDto {
  @ApiProperty({ example: 'Sardor', description: 'Xodim ismi' })
  @IsNotEmpty({ message: 'Ism kiritilishi shart' })
  @IsString()
  @Length(2, 80, { message: 'Ism 2 dan 80 gacha belgidan iborat boʻlishi kerak' })
  name!: string;

  @ApiProperty({ example: '+998901112233', description: 'Telefon raqam (+998XXXXXXXXX)' })
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @Matches(/^\+998\d{9}$/, {
    message: 'Telefon raqami +998 bilan boshlanishi va 9 ta raqamdan iborat boʻlishi kerak',
  })
  phone!: string;

  @ApiProperty({ example: '1111', description: '4 xonali PIN kod' })
  @IsNotEmpty({ message: 'Parol (PIN) kiritilishi shart' })
  @Matches(/^\d{4}$/, { message: 'Parol aynan 4 xonali raqam (PIN) boʻlishi kerak' })
  password!: string;

  @ApiProperty({ example: 'manager', description: 'Roli (default: manager)', required: false })
  @IsOptional()
  role?: string;
}
