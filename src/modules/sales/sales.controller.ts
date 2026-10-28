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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { SalesService } from './sales.service.js';
import { CreateSaleDto } from './dto/create-sale.dto.js';
import { CreateLegacySaleDto } from './dto/create-legacy-sale.dto.js';
import { PromiseDateDto } from './dto/promise-date.dto.js';
import { CancelSaleDto } from './dto/cancel-sale.dto.js';
import { GetSalesDto } from './dto/get-sales.dto.js';
import { PaginatedSalesResponseDto } from './dto/sales-response.dto.js';
import { UpdatePassportDto } from './dto/update-passport.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { MaintenanceGuard } from '../../common/guards/maintenance.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';

/** Pasport rasmi: 8 MB dan katta fayl xotiraga to'liq o'qilmasdan rad etiladi. */
const PASSPORT_UPLOAD = { limits: { fileSize: 8 * 1024 * 1024, files: 1 } };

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

  @Post('legacy')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Avvalgi mashinani sotuv tarixi bilan kiritish (bitta tranzaksiyada)',
    description:
      'Ilovadan oldin (2023-yildan) sotilgan mashina, xaridor va toʻlangan oylarni biratoʻla saqlaydi.',
  })
  async createLegacySale(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: CreateLegacySaleDto,
  ) {
    return this.salesService.createLegacySale(dealershipId, dto);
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

  @Put(':id/passport')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mijoz pasporti va JShShIR ma\u2018lumotlarini tahrirlash',
    description: 'Sotuvdan keyin pasport raqami va PINFL ni yangilash.',
  })
  async updatePassport(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePassportDto,
  ) {
    return this.salesService.updatePassport(dealershipId, id, dto);
  }

  @Post(':id/passport-photo')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('photo', PASSPORT_UPLOAD))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        photo: {
          type: 'string',
          format: 'binary',
          description: 'Pasport rasmi (JPEG, PNG, WebP — maks 8MB)',
        },
      },
      required: ['photo'],
    },
  })
  @ApiOperation({
    summary: 'Mijoz pasport rasmini yuklash',
    description:
      'Faqat JPEG, PNG, WebP formatda va 8 MB gacha. Qayta yuklanganda eski rasm almashtiriladi.',
  })
  async uploadPassportPhoto(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @UploadedFile() file?: any,
  ) {
    return this.salesService.uploadPassportPhoto(dealershipId, id, file);
  }

  @Get(':id/passport-photo')
  @ApiOperation({
    summary: 'Mijoz pasport rasmini olish (Faqat avtorizatsiya bilan)',
    description:
      'Faqat o\u2018z dilerligiga tegishli sotuvning pasport rasmini qaytaradi.',
  })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  async getPassportPhoto(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    return this.salesService.getPassportPhoto(dealershipId, id, res);
  }

  @Post(':id/passport-photo-back')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('photo', PASSPORT_UPLOAD))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        photo: {
          type: 'string',
          format: 'binary',
          description: 'Pasport orqa tomon rasmi (JPEG, PNG, WebP — maks 8MB)',
        },
      },
      required: ['photo'],
    },
  })
  @ApiOperation({
    summary: 'Mijoz pasportining orqa tomon rasmini yuklash',
    description:
      'Faqat JPEG, PNG, WebP formatda va 8 MB gacha. Qayta yuklanganda eski rasm almashtiriladi.',
  })
  async uploadPassportPhotoBack(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @UploadedFile() file?: any,
  ) {
    return this.salesService.uploadPassportPhotoBack(dealershipId, id, file);
  }

  @Get(':id/passport-photo-back')
  @ApiOperation({
    summary:
      'Mijoz pasportining orqa tomon rasmini olish (Faqat avtorizatsiya bilan)',
    description:
      'Faqat o‘z dilerligiga tegishli sotuvning pasport orqa tomon rasmini qaytaradi.',
  })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  async getPassportPhotoBack(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    return this.salesService.getPassportPhotoBack(dealershipId, id, res);
  }

  @UseGuards(MaintenanceGuard)
  @Roles('owner')
  @Post('migrate-passport')
  @ApiOperation({
    summary: 'Eski izohlardagi pasport ma‘lumotlarini ko‘chirish',
    description:
      '[[PASPORT AD1234567;50208037340059]] belgilarini ustunlarga ko‘chiradi va izohni tozalaydi.',
  })
  async migratePassport(@CurrentDealershipId() dealershipId: string) {
    return this.salesService.migratePassportNotes(dealershipId);
  }

  @UseGuards(MaintenanceGuard)
  @Roles('owner')
  @Post('migrate-legacy')
  @ApiOperation({
    summary: 'Eski izohlardagi avvalgi mashina va jadvallarni ko‘chirish',
    description:
      '[[AVVALGI]] va [[JADVAL ...]] belgilarini ustunlarga va sale_schedule ga ko‘chiradi va izohni tozalaydi.',
  })
  async migrateLegacy(@CurrentDealershipId() dealershipId: string) {
    return this.salesService.migrateLegacyNotes(dealershipId);
  }

  @UseGuards(MaintenanceGuard)
  @Roles('owner')
  @Post('cleanup-test-data')
  @ApiOperation({
    summary: 'Sinov va dummy maʼlumotlarni tozalash (QA/test tozalash)',
    description:
      'Wwssss, Aaaaaa, Hyyy kabi test mijozlar yozuvlarini va ularga bogʻliq toʻlovlarni tozalaydi.',
  })
  async cleanupTestData(@CurrentDealershipId() dealershipId: string) {
    return this.salesService.cleanupTestData(dealershipId);
  }
}
