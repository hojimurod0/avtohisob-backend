import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { DealerService } from './dealer.service.js';
import { CreateDealerDto } from './dto/create-dealer.dto.js';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';

@ApiTags('Dealers & Showrooms (Avtosalonlar)')
@Controller('dealers')
export class DealerController {
  constructor(private readonly dealerService: DealerService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Barcha dilerlar va avtosalonlar roʻyxati',
  })
  @ApiQuery({ name: 'city', required: false, description: 'Shahar boʻyicha filter' })
  async getAllDealers(
    @Query() query: PaginationQueryDto,
    @Query('city') city?: string,
  ) {
    return this.dealerService.getAllDealers({ ...query, city });
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Get('profile/my')
  @ApiOperation({
    summary: 'Joriy dilerning shaxsiy profili',
  })
  async getMyProfile(@CurrentUser('id') userId: string) {
    return this.dealerService.getMyProfile(userId);
  }

  @Public()
  @Get(':slug')
  @ApiOperation({
    summary: 'Bitta diler/avtosalon sahifasi va avtomobillari',
  })
  async getDealerBySlug(@Param('slug') slug: string) {
    return this.dealerService.getDealerBySlug(slug);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Diler sifatida roʻyxatdan oʻtish / profil yaratish',
  })
  @ResponseMessage('dealer.created')
  async createProfile(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateDealerDto,
  ) {
    return this.dealerService.createProfile(userId, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth('JWT-auth')
  @Patch(':id/verify')
  @ApiOperation({
    summary: 'Dilerni tasdiqlash (Faqat ADMIN)',
  })
  @ResponseMessage('common.updated_success')
  async verifyDealer(
    @Param('id') dealerId: string,
    @Body('verified') verified: boolean,
  ) {
    return this.dealerService.verifyDealer(dealerId, verified);
  }
}
