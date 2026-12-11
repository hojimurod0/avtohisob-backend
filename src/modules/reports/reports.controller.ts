import { OwnerOnly } from '../../common/decorators/staff-access.decorator.js';
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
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
import { ProfitReportResponseDto } from './dto/profit-response.dto.js';
import { ProfitQueryDto } from './dto/profit-query.dto.js';
import {
  ReportDateQueryDto,
  ReportMonthQueryDto,
} from './dto/report-query.dto.js';

@ApiTags('Reports (kassa & hisobotlar)')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @OwnerOnly()
  @Get('cash')
  @ApiOperation({
    summary: 'Kassa sahifasining barcha maʼlumoti (bitta soʻrov bilan)',
    description:
      'Bugungi tushum, bu oy kutilayotgan toʻlovlar, kechikkan qarzlar va kelgusi oylar taqvimi.',
  })
  @ApiOkResponse({
    type: CashReportResponseDto,
    description: 'Kassa hisoboti muvaffaqiyatli qaytarildi',
  })
  async getCashReport(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: ReportDateQueryDto,
  ) {
    return this.reportsService.getCashReport(
      dealershipId,
      query.date || undefined,
    );
  }

  @OwnerOnly()
  @Get('today-payments')
  @ApiOperation({
    summary: 'Bugun kimdan pul tushdi roʻyxati',
  })
  @ApiOkResponse({
    type: [TodayPaymentItemDto],
    description: 'Bugungi toʻlovlar roʻyxati',
  })
  async getTodayPayments(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: ReportDateQueryDto,
  ) {
    return this.reportsService.getTodayPayments(
      dealershipId,
      query.date || undefined,
    );
  }

  @OwnerOnly()
  @Get('month')
  @ApiOperation({
    summary: 'Oy boʻyicha kim qancha toʻlashi kerak',
  })
  @ApiOkResponse({
    type: [MonthReportItemDto],
    description: 'Oy boʻyicha toʻlov rejalari jadvali',
  })
  async getMonthReport(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: ReportMonthQueryDto,
  ) {
    return this.reportsService.getMonthReport(
      dealershipId,
      query.month,
      query.mode,
    );
  }

  @OwnerOnly()
  @Get('profit')
  @ApiOperation({
    summary: 'Davr boʻyicha foyda, sof foyda va kassa (faqat egasi)',
    description:
      'Davr — sotuv sanasi boʻyicha (from/to kiradi; berilmasa — butun davr). Bekor qilinganlar kirmaydi, ' +
      'avvalgi (legacy) sotuvlar foydaga kirmaydi. Foyda = sotuv narxi − (olingan narx + mashina xarajatlari); ' +
      'olingan narxi kiritilmagan sotuvlar `unknown_count` da. Sof foyda = foyda − umumiy xarajatlar. ' +
      'Kassa: void boʻlmagan toʻlovlar toʻlov sanasi boʻyicha (naqdga oʻxshash / nasiya).',
  })
  @ApiOkResponse({
    type: ProfitReportResponseDto,
    description: 'Davr hisoboti',
  })
  async getProfitReport(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: ProfitQueryDto,
  ) {
    return this.reportsService.getProfitReport(dealershipId, {
      from: query.from || undefined,
      to: query.to || undefined,
    });
  }

  @Get('overdue')
  @ApiOperation({
    summary: 'Kechikkan toʻlovlar roʻyxati',
  })
  @ApiOkResponse({
    type: [OverdueReportItemDto],
    description:
      'Kechikkan toʻlovlar roʻyxati (kunlar boʻyicha kamayish tartibida)',
  })
  async getOverdueReport(@CurrentDealershipId() dealershipId: string) {
    return this.reportsService.getOverdueReport(dealershipId);
  }
}
