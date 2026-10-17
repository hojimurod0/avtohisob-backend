import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, Matches } from 'class-validator';

export class ChangePasswordDto {
  @ApiProperty({ example: '7777', description: 'Eski PIN kod' })
  @IsNotEmpty({ message: 'Eski parol kiritilishi shart' })
  @Matches(/^\d{4}$/, {
    message: 'Eski parol aynan 4 xonali raqam (PIN) boʻlishi kerak',
  })
  old_password!: string;

  @ApiProperty({ example: '8888', description: 'Yangi PIN kod' })
  @IsNotEmpty({ message: 'Yangi parol kiritilishi shart' })
  @Matches(/^\d{4}$/, {
    message: 'Yangi parol aynan 4 xonali raqam (PIN) boʻlishi kerak',
  })
  new_password!: string;
}
