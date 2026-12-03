import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AuthService } from './auth.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshDto } from './dto/refresh.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/staff-access.decorator.js';
import type { AuthUser } from '../../common/helpers/staff-access.helper.js';
import { Throttle } from '@nestjs/throttler';

@ApiTags('Auth (autentifikatsiya)')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Yangi diler va owner yaratish',
    description: 'Yangi avtosalon va uning egasini roʻyxatdan oʻtkazish.',
  })
  @ApiResponse({
    status: 201,
    description: 'Muvaffaqiyatli roʻyxatdan oʻtildi',
  })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tizimga kirish',
    description: 'Telefon raqam va 4 xonali PIN orqali tizimga kirish.',
  })
  @ApiResponse({ status: 200, description: 'Muvaffaqiyatli kirildi' })
  @ApiResponse({ status: 401, description: 'Telefon yoki parol notoʻgʻri' })
  @ApiResponse({
    status: 429,
    description:
      'Telefon+IP: 5 xato → 15 daqiqa; IP: 20 xato → 15 daqiqa; telefon: 15 xato → 15 daqiqa',
  })
  @ApiResponse({
    status: 403,
    description: 'DEALERSHIP_BLOCKED yoki SUBSCRIPTION_EXPIRED',
  })
  async login(@Body() dto: LoginDto, @Req() req: Request) {
    // `trust proxy` bilan req.ip — nginx bergan haqiqiy mijoz IP'si.
    return this.authService.login(dto, req.ip || 'unknown');
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Yangi access token olish',
    description:
      'Refresh token evaziga yangi access va refresh token juftligini oladi.',
  })
  async refresh(@Body() dto: RefreshDto) {
    return this.authService.refresh(dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Get('me')
  @ApiOperation({
    summary: 'Joriy diler maʼlumotlari',
  })
  async getMe(
    @CurrentDealershipId() dealershipId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.authService.getMe(dealershipId, user);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tizimdan chiqish',
  })
  async logout(
    @CurrentDealershipId() dealershipId: string,
    @Body('refresh_token') refreshToken?: string,
    @Body('device_token') deviceToken?: string,
  ) {
    return this.authService.logout(dealershipId, refreshToken, deviceToken);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Put('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Parolni oʻzgartirish',
  })
  async changePassword(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.authService.changePassword(dealershipId, dto, user);
  }
}
