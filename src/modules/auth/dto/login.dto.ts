import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    example: '+998901234567',
    description: 'Telefon raqam',
  })
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @IsString()
  phone!: string;

  @ApiProperty({
    example: 'StrongPassword123!',
    description: 'Parol',
  })
  @IsNotEmpty({ message: 'Parol kiritilishi shart' })
  @IsString()
  password!: string;
}
