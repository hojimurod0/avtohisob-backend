import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { SalesService } from './sales.service.js';
import { CreateSaleDto } from './dto/create-sale.dto.js';
import { PromiseDateDto } from './dto/promise-date.dto.js';
import { CancelSaleDto } from './dto/cancel-sale.dto.js';
import { GetSalesDto } from './dto/get-sales.dto.js';
import { PaginatedSalesResponseDto } from './dto/sales-response.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';

@ApiTags('Sales (sotuv shartnomalari)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@Controller('sales')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get()
  @ApiOperation({
    summary: 'Sotuvlar roʻyxati va qidiruv (sahifalangan)',
    description: 'Barcha sotuvlarni page va limit orqali sahifalab olish.',
  })
  @ApiOkResponse({
    type: PaginatedSalesResponseDto,
    description: 'Sahifalangan sotuvlar roʻyxati',
  })
  async getSales(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: GetSalesDto,
  ) {
    return this.salesService.getSales(dealershipId, query);
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sotishdan oldin hisob-kitob (saqlamasdan)',
    description:
      'Sotuv shartnomasi tasdiqlash sahifasi uchun jadval va oylik summalarni hisoblaydi.',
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
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: CreateSaleDto,
  ) {
    return this.salesService.createSale(dealershipId, dto);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Bitta sotuv shartnomasi toʻliq maʼlumotlari',
  })
  async getSaleById(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.salesService.getSaleById(dealershipId, id);
  }

  @Put(':id/promise')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mijoz toʻlov vaʼda sanasi va izohini kiritish',
  })
  async updatePromise(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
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
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Body() dto: CancelSaleDto,
  ) {
    return this.salesService.cancelSale(dealershipId, id, dto.reason);
  }

  @Get(':id/report-text')
  @ApiOperation({
    summary: 'Hisobchiga yuboriladigan tayyor hisobot matni',
  })
  async getReportText(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.salesService.getReportText(dealershipId, id);
  }
}
