import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { SendOtpDto } from './dto/send-otp.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('otp/send')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({
    summary: 'SMS orqali OTP tasdiqlash kodi yuborish',
    description: 'Telefon raqamiga 6 xonali tasdiqlash kodini yuboradi.',
  })
  @ApiResponse({ status: 200, description: 'SMS kodi muvaffaqiyatli yuborildi' })
  @ResponseMessage('auth.otp_sent')
  async sendOtp(@Body() dto: SendOtpDto) {
    return this.authService.sendOtp(dto);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({
    summary: 'OTP kodini tekshirish',
    description: 'SMS orqali kelgan tasdiqlash kodining toʻgʻriligini tekshiradi.',
  })
  @ApiResponse({ status: 200, description: 'OTP kodi tasdiqlandi' })
  @ResponseMessage('common.success')
  async verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyOtp(dto);
  }

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Yangi foydalanuvchini roʻyxatdan oʻtkazish',
    description: 'Xaridor yoki Diler sifatida roʻyxatdan oʻtish.',
  })
  @ApiResponse({ status: 201, description: 'Foydalanuvchi muvaffaqiyatli yaratildi' })
  @ResponseMessage('auth.registered_success')
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tizimga kirish (Login)',
    description: 'Telefon raqam va parol orqali tizimga kirish.',
  })
  @ApiResponse({ status: 200, description: 'Muvaffaqiyatli kirildi' })
  @ResponseMessage('auth.login_success')
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'JWT tokenni yangilash (Refresh Token)',
    description: 'Eski refresh token evaziga yangi access va refresh token juftligini oladi.',
  })
  @ApiResponse({ status: 200, description: 'Token muvaffaqiyatli yangilandi' })
  @ResponseMessage('auth.token_refreshed')
  async refreshToken(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshToken(dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tizimdan chiqish (Logout)',
    description: 'Foydalanuvchining refresh tokenini bekor qiladi.',
  })
  @ApiResponse({ status: 200, description: 'Tizimdan chiqildi' })
  @ResponseMessage('auth.logout_success')
  async logout(@CurrentUser('id') userId: string) {
    return this.authService.logout(userId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Get('me')
  @ApiOperation({
    summary: 'Joriy foydalanuvchi profili',
    description: 'JWT token egasining profil maʼlumotlarini qaytaradi.',
  })
  async getMe(@CurrentUser() user: any) {
    return user;
  }
}
