import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('Notifications')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'Bildirishnomalar roʻyxati (sahifalash bilan)' })
  @ApiQuery({ name: 'page', required: false, example: 1, type: Number })
  @ApiQuery({ name: 'limit', required: false, example: 20, type: Number })
  @ApiResponse({ status: 200, description: 'Bildirishnomalar roʻyxati' })
  async getNotifications(
    @CurrentDealershipId() dealershipId: number,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
    const limitNum = Math.max(1, parseInt(limit || '20', 10) || 20);

    return this.notificationsService.getNotifications(
      dealershipId,
      pageNum,
      limitNum,
    );
  }

  @Post(':id/read')
  @ApiOperation({ summary: 'Bildirishnomani oʻqilgan deb belgilash' })
  @ApiParam({ name: 'id', description: 'Bildirishnoma ID si' })
  @ApiResponse({ status: 200, description: 'Oʻqildi deb belgilandi' })
  async markAsRead(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.notificationsService.markAsRead(dealershipId, id);
  }
}
