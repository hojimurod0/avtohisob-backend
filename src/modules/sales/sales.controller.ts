import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SalesService } from './sales.service.js';
import { CreateSaleDto } from './dto/create-sale.dto.js';
import { PromiseDateDto } from './dto/promise-date.dto.js';
import { CancelSaleDto } from './dto/cancel-sale.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';

@ApiTags('Sales (Sotuv shartnomalari)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@Controller('sales')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get()
  @ApiOperation({ summary: 'Sotuvlar roʻyxati va qidiruv' })
  @ApiQuery({ name: 'status', required: false, description: 'active / closed / cancelled' })
  @ApiQuery({ name: 'q', required: false, description: 'Xaridor ismi, tel yoki mashina raqami' })
  async getSales(
    @CurrentDealershipId() dealershipId: number,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    return this.salesService.getSales(dealershipId, status, q);
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sotishdan oldin hisob-kitob (saqlamasdan)',
    description: 'Sotuv shartnomasi tasdiqlash sahifasi uchun jadval va oylik summalarni hisoblaydi.',
  })
  async previewSale(@Body() dto: CreateSaleDto) {
    return this.salesService.previewSale(dto);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Yangi sotuv yaratish (DB tranzaksiyada)',
  })
  async createSale(
    @CurrentDealershipId() dealershipId: number,
    @CurrentUser('id') userId: number,
    @Body() dto: CreateSaleDto,
  ) {
    return this.salesService.createSale(dealershipId, userId, dto);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Bitta sotuv shartnomasi toʻliq maʼlumotlari',
  })
  async getSaleById(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.salesService.getSaleById(dealershipId, id);
  }

  @Put(':id/promise')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mijoz toʻlov vaʼda sanasi va izohini kiritish',
  })
  async updatePromise(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PromiseDateDto,
  ) {
    return this.salesService.updatePromise(dealershipId, id, dto);
  }

  @Roles('owner')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sotuvni bekor qilish (Faqat owner)',
  })
  async cancelSale(
    @CurrentDealershipId() dealershipId: number,
    @CurrentUser('id') userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CancelSaleDto,
  ) {
    return this.salesService.cancelSale(dealershipId, userId, id, dto.reason);
  }

  @Get(':id/report-text')
  @ApiOperation({
    summary: 'Hisobchiga yuboriladigan tayyor hisobot matni',
  })
  async getReportText(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.salesService.getReportText(dealershipId, id);
  }
}
