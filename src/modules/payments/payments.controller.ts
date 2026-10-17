import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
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
import { PaymentsService } from './payments.service.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { VoidPaymentDto } from './dto/void-payment.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';

@ApiTags('Payments (Toʻlovlar & Kvitansiyalar)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('sales/:id/payments')
  @ApiOperation({ summary: 'Shartnoma boʻyicha barcha toʻlovlar roʻyxati' })
  async getSalePayments(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) saleId: number,
  ) {
    return this.paymentsService.getSalePayments(dealershipId, saleId);
  }

  @Post('sales/:id/payments/preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Toʻlov qaysi oylarga taqsimlanishini koʻrish' })
  async previewPayment(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) saleId: number,
    @Body('amount') amount: number,
  ) {
    return this.paymentsService.previewPayment(
      dealershipId,
      saleId,
      Number(amount || 0),
    );
  }

  @Post('sales/:id/payments')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Toʻlov qabul qilish' })
  async createPayment(
    @CurrentDealershipId() dealershipId: number,
    @CurrentUser('id') userId: number,
    @Param('id', ParseIntPipe) saleId: number,
    @Body() dto: CreatePaymentDto,
  ) {
    return this.paymentsService.createPayment(
      dealershipId,
      userId,
      saleId,
      dto,
    );
  }

  @Roles('owner')
  @Post('payments/:id/void')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Toʻlovni bekor qilish (Faqat owner)' })
  async voidPayment(
    @CurrentDealershipId() dealershipId: number,
    @CurrentUser('id') userId: number,
    @Param('id', ParseIntPipe) paymentId: number,
    @Body() dto: VoidPaymentDto,
  ) {
    return this.paymentsService.voidPayment(
      dealershipId,
      userId,
      paymentId,
      dto,
    );
  }

  @Get('payments')
  @ApiOperation({ summary: 'Davr boʻyicha toʻlovlar roʻyxati (kassa uchun)' })
  @ApiQuery({
    name: 'from',
    required: false,
    description: 'Boshlanish sanasi (YYYY-MM-DD)',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    description: 'Tugash sanasi (YYYY-MM-DD)',
  })
  async getPayments(
    @CurrentDealershipId() dealershipId: number,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.paymentsService.getPayments(dealershipId, from, to);
  }

  @Get('payments/:id/receipt')
  @ApiOperation({ summary: 'Kvitansiya maʼlumotlari' })
  async getReceipt(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.paymentsService.getReceipt(dealershipId, id);
  }
}
