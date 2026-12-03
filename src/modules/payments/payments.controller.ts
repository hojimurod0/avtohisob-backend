import type { Actor } from '../../common/helpers/staff-access.helper.js';
import { CurrentActor } from '../../common/decorators/staff-access.decorator.js';
import { OwnerOnly } from '../../common/decorators/staff-access.decorator.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Headers,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PaymentsService } from './payments.service.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { VoidPaymentDto } from './dto/void-payment.dto.js';
import { GetPaymentsDto } from './dto/get-payments.dto.js';
import { PaginatedPaymentsResponseDto } from './dto/payments-response.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';

@ApiTags('Payments (toʻlovlar & kvitansiyalar)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('sales/:id/payments')
  @ApiOperation({ summary: 'Shartnoma boʻyicha barcha toʻlovlar roʻyxati' })
  async getSalePayments(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') saleId: string,
  ) {
    return this.paymentsService.getSalePayments(dealershipId, saleId);
  }

  @Post('sales/:id/payments/preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Toʻlov qaysi oylarga taqsimlanishini koʻrish' })
  async previewPayment(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') saleId: string,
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
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Takroriy to‘lovning oldini olish uchun noyob kalit',
  })
  @ApiHeader({
    name: 'X-Device-Token',
    required: false,
    description:
      'To‘lov qilgan xodimning o‘ziga push bormasligi uchun qurilma tokeni',
  })
  async createPayment(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') saleId: string,
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-device-token') callerDeviceToken?: string,
    @CurrentActor() actor?: Actor,
  ) {
    return this.paymentsService.createPayment(
      dealershipId,
      saleId,
      dto,
      idempotencyKey,
      callerDeviceToken,
      actor,
    );
  }

  @Roles('owner')
  @OwnerOnly()
  @Post('payments/:id/void')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Toʻlovni bekor qilish (Faqat owner)' })
  async voidPayment(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') paymentId: string,
    @Body() dto: VoidPaymentDto,
  ) {
    return this.paymentsService.voidPayment(dealershipId, paymentId, dto);
  }

  @Get('payments')
  @ApiOperation({
    summary: 'Davr boʻyicha toʻlovlar roʻyxati (kassa uchun, sahifalangan)',
    description:
      'Toʻlovlar roʻyxatini sana oraligʻi va page/limit boʻyicha sahifalab olish.',
  })
  @ApiOkResponse({
    type: PaginatedPaymentsResponseDto,
    description: 'Sahifalangan toʻlovlar roʻyxati',
  })
  async getPayments(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: GetPaymentsDto,
  ) {
    return this.paymentsService.getPayments(dealershipId, query);
  }

  @Get('payments/:id/receipt')
  @ApiOperation({ summary: 'Kvitansiya maʼlumotlari' })
  async getReceipt(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.paymentsService.getReceipt(dealershipId, id);
  }
}
