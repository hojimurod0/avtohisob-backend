import {
  Body,
  Controller,
  Delete,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { DevicesService } from './devices.service.js';
import { RegisterDeviceDto } from './dto/register-device.dto.js';

@ApiTags('Devices')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('devices')
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @Post()
  @ApiOperation({
    summary:
      'Qurilma tokenini roʻyxatdan oʻtkazish (login va token yangilanganda)',
  })
  @ApiResponse({ status: 201, description: 'Token saqlandi' })
  async register(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: RegisterDeviceDto,
  ) {
    return this.devicesService.registerDevice(dealershipId, dto);
  }

  @Delete(':token')
  @ApiOperation({ summary: 'Qurilma tokenini oʻchirish (logout da)' })
  @ApiParam({ name: 'token', description: 'FCM qurilma tokeni' })
  @ApiResponse({ status: 200, description: 'Token oʻchirildi' })
  async remove(@Param('token') token: string) {
    return this.devicesService.removeDevice(token);
  }
}
