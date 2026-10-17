import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { InquiryService } from './inquiry.service.js';
import { CreateInquiryDto } from './dto/create-inquiry.dto.js';
import { UpdateInquiryStatusDto } from './dto/update-inquiry-status.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';

@ApiTags('Inquiries & Test Drives (Mijoz soʻrovlari)')
@Controller('inquiries')
export class InquiryController {
  constructor(private readonly inquiryService: InquiryService) {}

  @UseGuards(OptionalJwtAuthGuard)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Avtomobil boʻyicha soʻrov yoki test-drayvga yozilish',
    description: 'Roʻyxatdan oʻtgan yoki mehmon foydalanuvchilar murojaat qila oladi.',
  })
  @ResponseMessage('car.inquiry_submitted')
  async createInquiry(
    @CurrentUser('id') userId: string | null,
    @Body() dto: CreateInquiryDto,
  ) {
    return this.inquiryService.createInquiry(userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Get('my')
  @ApiOperation({
    summary: 'Mening eʼlonlarimga kelgan barcha soʻrovlar (Diler/Sotuvchi uchun)',
  })
  async getMyInquiries(@CurrentUser('id') userId: string) {
    return this.inquiryService.getMyInquiries(userId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Patch(':id/status')
  @ApiOperation({
    summary: 'Soʻrov holatini yangilash (CONTACTED, SCHEDULED, COMPLETED, CANCELLED)',
  })
  @ResponseMessage('car.inquiry_updated')
  async updateStatus(
    @CurrentUser('id') userId: string,
    @Param('id') inquiryId: string,
    @Body() dto: UpdateInquiryStatusDto,
  ) {
    return this.inquiryService.updateStatus(userId, inquiryId, dto);
  }
}
