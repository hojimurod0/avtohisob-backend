import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class UpdateFcmTokenDto {
  @ApiProperty({
    example: 'dK_6Zl9jY3X:APA91bF...',
    description: 'Firebase Cloud Messaging qurilma tokeni',
  })
  @IsNotEmpty({ message: 'FCM token kiritilishi shart' })
  @IsString()
  fcmToken!: string;
}
