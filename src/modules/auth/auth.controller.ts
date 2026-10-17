import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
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
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';

@ApiTags('Auth (Autentifikatsiya)')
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
    description: '5 ta xato urinishdan soʻng 15 daqiqa blok',
  })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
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
    summary: 'Joriy foydalanuvchi maʼlumotlari',
  })
  async getMe(@CurrentUser('id') userId: number) {
    return this.authService.getMe(userId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tizimdan chiqish',
  })
  async logout(
    @CurrentUser('id') userId: number,
    @Body('refresh_token') refreshToken?: string,
    @Body('device_token') deviceToken?: string,
  ) {
    return this.authService.logout(userId, refreshToken, deviceToken);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Put('password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'PIN kodni oʻzgartirish',
  })
  async changePassword(
    @CurrentUser('id') userId: number,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(userId, dto);
  }
}
