import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { PublicLinksService } from './public-links.service.js';

/** Egasi va xodim: sotuvning ochiq qarz havolasini yaratish / bekor qilish. */
@ApiTags('Public links')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('sales')
export class SalePublicLinkController {
  constructor(private readonly service: PublicLinksService) {}

  @Post(':id/public-link')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Qarz havolasini yaratish yoki mavjudini qaytarish' })
  create(@CurrentDealershipId() dealershipId: string, @Param('id') id: string) {
    return this.service.createOrGet(dealershipId, id);
  }

  @Delete(':id/public-link')
  @ApiOperation({ summary: 'Qarz havolasini bekor qilish' })
  revoke(@CurrentDealershipId() dealershipId: string, @Param('id') id: string) {
    return this.service.revoke(dealershipId, id);
  }
}

/** Ochiq (autentifikatsiyasiz) qarz sahifasi ma'lumoti — IP bo'yicha qattiq cheklov (20/daqiqa). */
@ApiTags('Public links')
@Controller('public/sales')
export class PublicSaleController {
  constructor(private readonly service: PublicLinksService) {}

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get(':token')
  @ApiOperation({ summary: 'Mijozga ochiq qarz holati (loginsiz)' })
  get(@Param('token') token: string) {
    return this.service.getPublic(token);
  }
}
