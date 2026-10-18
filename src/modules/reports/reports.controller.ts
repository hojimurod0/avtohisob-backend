import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { ReportsService } from './reports.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import {
  CashReportResponseDto,
  MonthReportItemDto,
  OverdueReportItemDto,
  TodayPaymentItemDto,
} from './dto/reports-response.dto.js';

@ApiTags('Reports (kassa & hisobotlar)')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('cash')
  @ApiOperation({
    summary: 'Kassa sahifasining barcha maʼlumoti (bitta soʻrov bilan)',
    description:
      'Bugungi tushum, bu oy kutilayotgan toʻlovlar, kechikkan qarzlar va kelgusi oylar taqvimi.',
  })
  @ApiQuery({ name: 'date', required: false, description: 'Sana (YYYY-MM-DD)' })
  @ApiOkResponse({
    type: CashReportResponseDto,
    description: 'Kassa hisoboti muvaffaqiyatli qaytarildi',
  })
  async getCashReport(
    @CurrentDealershipId() dealershipId: string,
    @Query('date') date?: string,
  ) {
    return this.reportsService.getCashReport(dealershipId, date);
  }

  @Get('today-payments')
  @ApiOperation({
    summary: 'Bugun kimdan pul tushdi roʻyxati',
  })
  @ApiQuery({ name: 'date', required: false, description: 'Sana (YYYY-MM-DD)' })
  @ApiOkResponse({
    type: [TodayPaymentItemDto],
    description: 'Bugungi toʻlovlar roʻyxati',
  })
  async getTodayPayments(
    @CurrentDealershipId() dealershipId: string,
    @Query('date') date?: string,
  ) {
    return this.reportsService.getTodayPayments(dealershipId, date);
  }

  @Get('month')
  @ApiOperation({
    summary: 'Oy boʻyicha kim qancha toʻlashi kerak',
  })
  @ApiQuery({ name: 'month', required: false, description: 'Oy (YYYY-MM)' })
  @ApiQuery({
    name: 'mode',
    required: false,
    description: 'plan (barchasi) yoki left (faqat qolganlar)',
  })
  @ApiOkResponse({
    type: [MonthReportItemDto],
    description: 'Oy boʻyicha toʻlov rejalari jadvali',
  })
  async getMonthReport(
    @CurrentDealershipId() dealershipId: string,
    @Query('month') month?: string,
    @Query('mode') mode?: 'plan' | 'left',
  ) {
    return this.reportsService.getMonthReport(dealershipId, month, mode);
  }

  @Get('overdue')
  @ApiOperation({
    summary: 'Kechikkan toʻlovlar roʻyxati',
  })
  @ApiOkResponse({
    type: [OverdueReportItemDto],
    description: 'Kechikkan toʻlovlar roʻyxati (kunlar boʻyicha kamayish tartibida)',
  })
  async getOverdueReport(@CurrentDealershipId() dealershipId: string) {
    return this.reportsService.getOverdueReport(dealershipId);
  }
}
