import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../../common/dto/pagination.dto.js';

export class NotificationItemDto {
  @ApiProperty({ example: 'uuid', description: 'Bildirishnoma ID si' })
  id!: string;

  @ApiProperty({ example: 'uuid', description: 'Dilerlik ID si' })
  dealership_id!: string;

  @ApiProperty({
    example: 'overdue',
    enum: ['overdue', 'due_today', 'payment', 'general'],
  })
  type!: string;

  @ApiProperty({ example: 'Kechikkan to‘lov' })
  title!: string;

  @ApiProperty({ example: 'Abror Toshmatov — 7 500 000 so‘m, 10 kun' })
  body!: string;

  @ApiPropertyOptional({ example: 'Abror Toshmatov — 7 500 000 so‘m, 10 kun' })
  message?: string;

  @ApiProperty({ example: false, description: 'Oʻqilganmi' })
  is_read!: boolean;

  @ApiPropertyOptional({ example: null, nullable: true })
  read_at?: Date | null;

  @ApiPropertyOptional({ example: 'uuid', nullable: true })
  sale_id?: string | null;

  @ApiProperty({ example: '2026-10-18T09:00:00.000Z' })
  created_at!: Date;

  @ApiPropertyOptional({ example: '2026-10-18T09:00:00.000Z' })
  sent_at?: Date;

  @ApiPropertyOptional({
    example: { type: 'overdue', sale_id: 'uuid', notification_id: 'uuid' },
  })
  data?: any;
}

export class NotificationsMetaDto extends PaginationMetaDto {
  @ApiProperty({
    example: 52,
    description:
      'Dilerning barcha oʻqilmagan bildirishnomalari soni (faqat shu sahifa emas)',
  })
  unread_count!: number;
}

export class PaginatedNotificationsResponseDto {
  @ApiProperty({ type: [NotificationItemDto] })
  data!: NotificationItemDto[];

  @ApiProperty({ type: NotificationsMetaDto })
  meta!: NotificationsMetaDto;
}
