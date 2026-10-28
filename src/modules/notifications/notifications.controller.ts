import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { MaintenanceGuard } from '../../common/guards/maintenance.guard.js';
import { getTashkentToday } from '../../common/helpers/tashkent-date.helper.js';
import { TestPushDto } from './dto/test-push.dto.js';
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
  ) {
    return this.notificationsService.getNotifications(dealershipId, query);
  }

  @Post(':id/read')
  @ApiOperation({ summary: 'Bildirishnomani oʻqilgan deb belgilash' })
  @ApiParam({ name: 'id', description: 'Bildirishnoma UUID si' })
  @ApiResponse({ status: 200, description: 'Oʻqildi deb belgilandi' })
  async markAsRead(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.notificationsService.markAsRead(dealershipId, id);
  }

  @Post('read-all')
  @ApiOperation({ summary: 'Barcha bildirishnomalarni oʻqilgan deb belgilash' })
  @ApiResponse({ status: 200, description: 'Barcha xabarlar oʻqildi' })
  async markAllAsRead(@CurrentDealershipId() dealershipId: string) {
    return this.notificationsService.markAllAsRead(dealershipId);
  }

  @UseGuards(MaintenanceGuard)
  @Post('test-push')
  @ApiOperation({
    summary: 'Sinov push xabari yuborish (FCM va qurilmani tekshirish)',
    description:
      'Token berilsa oʻsha tokenga, berilmasa joriy dilerning roʻyxatdan oʻtgan qurilmalariga sinov push xabari yuboradi.',
  })
  async sendTestPush(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: TestPushDto,
  ) {
    return this.notificationsService.sendTestPush(
      dealershipId,
      dto.token,
      dto.title,
      dto.body,
    );
  }

  @UseGuards(MaintenanceGuard)
  @Post('trigger-reminders')
  @ApiOperation({
    summary:
      'Kunlik bildirishnomalarni darhol hisoblash va yuborish (test/QA uchun)',
    description:
      '09:00 cron kutmasdan diler uchun kechikkan va bugun toʻlaydigan mijozlar boʻyicha push xabarlarni ishga tushiradi.',
  })
  async triggerReminders(@CurrentDealershipId() dealershipId: string) {
    const today = getTashkentToday();
    await this.notificationsService.processDealershipReminders(
      dealershipId,
      today,
    );
    return {
      success: true,
      message: `${today} sanasi uchun diler eslatmalari hisoblandi va yuborildi`,
    };
  }
}
