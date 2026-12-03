import { OwnerOnly } from '../../common/decorators/staff-access.decorator.js';
import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentDealership } from '../../common/decorators/current-dealership.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';
import { SettingsService } from './settings.service.js';

@ApiTags('Settings')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@OwnerOnly()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Dilerlik sozlamalarini olish' })
  @ApiResponse({ status: 200, description: 'Sozlamalar qaytarildi' })
  async getSettings(@CurrentDealership() dealershipId: string) {
    return this.settingsService.getSettings(dealershipId);
  }

  @Put()
  @Roles('owner')
  @ApiOperation({ summary: 'Dilerlik sozlamalarini yangilash (faqat owner)' })
  @ApiResponse({ status: 200, description: 'Sozlamalar yangilandi' })
  async updateSettings(
    @CurrentDealership() dealershipId: string,
    @Body() dto: UpdateSettingsDto,
  ) {
    return this.settingsService.updateSettings(dealershipId, dto);
  }
}
