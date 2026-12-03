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
import { CurrentUser } from '../../common/decorators/staff-access.decorator.js';
import {
  isStaffUser,
  type AuthUser,
} from '../../common/helpers/staff-access.helper.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard.js';
import { DevicesService } from './devices.service.js';
import { RegisterDeviceDto } from './dto/register-device.dto.js';

@ApiTags('Devices (qurilmalar va FCM tokenlar)')
@ApiBearerAuth('JWT-auth')
@Controller('devices')
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  @ApiOperation({
    summary:
      'Qurilma tokenini roʻyxatdan oʻtkazish (login va token yangilanganda)',
    description:
      'Ilova login paytida yoki FCM token yangilanganda token, platform (android/ios) va app_version yuboradi.',
  })
  @ApiResponse({ status: 201, description: 'Token muvaffaqiyatli saqlandi' })
  async register(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: RegisterDeviceDto,
    @CurrentUser() user?: AuthUser,
  ) {
    // S-9: qurilma kimniki — faqat tokendan (xodim → staff id, egasi → null).
    const staffId = isStaffUser(user) ? (user?.userId ?? null) : null;
    return this.devicesService.registerDevice(dealershipId, dto, staffId);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Delete(':token')
  @ApiOperation({
    summary: 'Qurilma tokenini oʻchirish (logout da)',
    description:
      'Logout paytida ilova oʻzining FCM tokenini bazadan oʻchiradi (sessiya eskirgan boʻlsa ham xavfsiz oʻchiradi).',
  })
  @ApiParam({ name: 'token', description: 'Oʻchiriladigan FCM qurilma tokeni' })
  @ApiResponse({ status: 200, description: 'Token oʻchirildi' })
  async remove(@Param('token') token: string) {
    return this.devicesService.removeDevice(token);
  }
}
