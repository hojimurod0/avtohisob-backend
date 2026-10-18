import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class TestPushDto {
  @ApiPropertyOptional({
    example:
      'cst6CMAcQ4G7Xne3RYr44x:APA91bH4-h-0rc42PVBGfNhT4hcm9A6lVXstf-dQIZ8sD0foD5aV2Z7Lb8Nsrm5ODFNOSX-He4082O4Ky1SXo93-dXsKquOlItakq6NkBifRKvDNACVst3s',
    description: 'FCM qurilma tokeni (agar berilmasa diler tokenlariga yuboriladi)',
  })
  @IsOptional()
  @IsString()
  token?: string;

  @ApiPropertyOptional({
    example: 'Avto Diller Sinov',
    description: 'Xabar sarlavhasi',
  })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional({
    example: 'Firebase Cloud Messaging muvaffaqiyatli ishlayapti!',
    description: 'Xabar matni',
  })
  @IsOptional()
  @IsString()
  body?: string;
}
