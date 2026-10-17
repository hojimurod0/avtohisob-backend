import { ApiProperty } from '@nestjs/swagger';
import { InquiryStatus } from '@prisma/client';
import { IsEnum, IsNotEmpty } from 'class-validator';

export class UpdateInquiryStatusDto {
  @ApiProperty({
    enum: InquiryStatus,
    example: InquiryStatus.CONTACTED,
    description: 'Yangi holat (PENDING, CONTACTED, SCHEDULED, COMPLETED, CANCELLED)',
  })
  @IsNotEmpty()
  @IsEnum(InquiryStatus)
  status!: InquiryStatus;
}
