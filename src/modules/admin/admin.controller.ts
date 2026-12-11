import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AdminAuthService, type AdminTokenPayload } from './admin-auth.service.js';
import { normalizeIp } from './admin-config.js';
import { AdminGuard, AdminLoginRoute } from './admin.guard.js';
import { AdminService, type AdminActor } from './admin.service.js';
import {
  AdminCreateDealershipDto,
  AdminExtendSubscriptionDto,
  AdminListDealershipsDto,
  AdminLoginDto,
  AdminResetPasswordDto,
  AdminUpdateDealershipDto,
} from './dto/admin.dto.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AdminRequest = Request & { admin?: AdminTokenPayload };

function actorOf(req: AdminRequest): AdminActor {
  return { login: req.admin?.sub ?? 'admin', ip: normalizeIp(req.ip) || 'unknown' };
}

/** Noto'g'ri ID ham "topilmadi" (400 emas): admin panel uchun bitta tushunarli javob. */
function dealershipId(id: string): string {
  if (!UUID_RE.test(id)) {
    throw new NotFoundException({
      code: 'DEALERSHIP_NOT_FOUND',
      message: 'Avtosalon topilmadi',
    });
  }
  return id.toLowerCase();
}

/**
 * Server egasining admin paneli API'si (`/api/v1/admin/...`). Diler tokeni bu yerda ishlamaydi.
 * ADMIN_LOGIN / ADMIN_PASSWORD_HASH / ADMIN_JWT_SECRET sozlanmagan bo'lsa barcha yo'llar 404.
 */
@ApiTags('Admin (server egasi)')
@UseGuards(AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly auth: AdminAuthService,
    private readonly admin: AdminService,
  ) {}

  @AdminLoginRoute()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Admin kirishi (token 12 soat, refresh yo\'q). IP bo\'yicha 5 xato → 15 daqiqa',
  })
  login(@Body() dto: AdminLoginDto, @Req() req: AdminRequest) {
    return this.auth.login(dto.login, dto.password, normalizeIp(req.ip) || 'unknown');
  }

  @ApiBearerAuth()
  @Get('dealerships')
  @ApiOperation({ summary: 'Avtosalonlar ro\'yxati (search, status=active|blocked|expired, page, limit)' })
  list(@Query() q: AdminListDealershipsDto) {
    return this.admin.list(q);
  }

  @ApiBearerAuth()
  @Post('dealerships')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Yangi avtosalon va egasining akkaunti (telefon + 4 xonali PIN) + obuna: aynan bittasi — months (1–120) | days (sinov) | until (YYYY-MM-DD), price ($, 0 mumkin)',
  })
  create(@Body() dto: AdminCreateDealershipDto, @Req() req: AdminRequest) {
    return this.admin.create(dto, actorOf(req));
  }

  @ApiBearerAuth()
  @Patch('dealerships/:id')
  @ApiOperation({ summary: 'Nomi, egasi, bloklash (status) va obuna muddati (paid_until)' })
  update(
    @Param('id') id: string,
    @Body() dto: AdminUpdateDealershipDto,
    @Req() req: AdminRequest,
  ) {
    return this.admin.update(dealershipId(id), dto, actorOf(req));
  }

  @ApiBearerAuth()
  @Post('dealerships/:id/subscription')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Obunani uzaytirish: aynan bittasi — months | days (sinov) | until (qo\'lda sana) va price ($): months/days hozirgi paid_until dan (o\'tgan bo\'lsa bugundan) qo\'shiladi',
  })
  extendSubscription(
    @Param('id') id: string,
    @Body() dto: AdminExtendSubscriptionDto,
    @Req() req: AdminRequest,
  ) {
    return this.admin.extendSubscription(dealershipId(id), dto, actorOf(req));
  }

  @ApiBearerAuth()
  @Post('dealerships/:id/reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Egasining PIN\'ini tiklash: barcha sessiyalar yopiladi' })
  resetPassword(
    @Param('id') id: string,
    @Body() dto: AdminResetPasswordDto,
    @Req() req: AdminRequest,
  ) {
    return this.admin.resetPassword(dealershipId(id), dto.password, actorOf(req));
  }

  @ApiBearerAuth()
  @Post('dealerships/:id/unlock')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Egasining kirish blokini olish (ko\'p xato PIN): urinishlar hisobi va blok nolga. PIN o\'zgarmaydi, sessiyalar yopilmaydi',
  })
  unlockLogin(@Param('id') id: string, @Req() req: AdminRequest) {
    return this.admin.unlockLogin(dealershipId(id), actorOf(req));
  }

  @ApiBearerAuth()
  @Get('stats')
  @ApiOperation({ summary: 'Umumiy statistika: salonlar soni, holatlar, rasmlar hajmi, diskdagi bo\'sh joy' })
  stats() {
    return this.admin.stats();
  }
}
