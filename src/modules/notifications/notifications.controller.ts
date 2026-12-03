import { Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { CurrentUser } from '../../common/decorators/staff-access.decorator.js';
import {
  isStaffUser,
  type AuthUser,
} from '../../common/helpers/staff-access.helper.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { GetNotificationsDto } from './dto/get-notifications.dto.js';
import { PaginatedNotificationsResponseDto } from './dto/notifications-response.dto.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('Notifications (bildirishnomalar)')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Bildirishnomalar roʻyxati (ilova qoʻngʻiroqcha ekrani uchun sahifalangan)',
  })
  @ApiOkResponse({
    type: PaginatedNotificationsResponseDto,
    description: 'Sahifalangan bildirishnomalar roʻyxati',
  })
  async getNotifications(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: GetNotificationsDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.notificationsService.getNotifications(
      dealershipId,
      query,
      isStaffUser(user),
    );
  }

  @Get('unread-count')
  @ApiOperation({
    summary: 'Oʻqilmagan bildirishnomalar soni (qoʻngʻiroqcha belgisi uchun)',
  })
  @ApiResponse({ status: 200, description: '{ unread_count: number }' })
  async getUnreadCount(
    @CurrentDealershipId() dealershipId: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.notificationsService.getUnreadCount(
      dealershipId,
      isStaffUser(user),
    );
  }

  @Post(':id/read')
  @ApiOperation({ summary: 'Bildirishnomani oʻqilgan deb belgilash' })
  @ApiParam({ name: 'id', description: 'Bildirishnoma UUID si' })
  @ApiResponse({ status: 200, description: 'Oʻqildi deb belgilandi' })
  async markAsRead(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.notificationsService.markAsRead(
      dealershipId,
      id,
      isStaffUser(user),
    );
  }

  @Post('read-all')
  @ApiOperation({ summary: 'Barcha bildirishnomalarni oʻqilgan deb belgilash' })
  @ApiResponse({ status: 200, description: 'Barcha xabarlar oʻqildi' })
  async markAllAsRead(
    @CurrentDealershipId() dealershipId: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.notificationsService.markAllAsRead(
      dealershipId,
      isStaffUser(user),
    );
  }
}
