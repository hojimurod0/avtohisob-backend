import {
  actorOf,
  type AuthUser,
  forbiddenForStaff,
  isStaffUser,
} from '../../common/helpers/staff-access.helper.js';
import {
  CurrentUser,
  OwnerOnly,
} from '../../common/decorators/staff-access.decorator.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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
import type { UploadedImage } from '../../common/services/passport-storage.service.js';
import { SalesService } from './sales.service.js';
import { CreateSaleDto } from './dto/create-sale.dto.js';
import { CreateLegacySaleDto } from './dto/create-legacy-sale.dto.js';
import { CancelSaleDto } from './dto/cancel-sale.dto.js';
import { GetSalesDto } from './dto/get-sales.dto.js';
import { PaginatedSalesResponseDto } from './dto/sales-response.dto.js';
import { UpdatePassportDto } from './dto/update-passport.dto.js';
import { UpdateSaleDto } from './dto/update-sale.dto.js';
import { SaleUpdateService } from './sales-update.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { MaintenanceGuard } from '../../common/guards/maintenance.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';

const PASSPORT_UPLOAD = { limits: { fileSize: 8 * 1024 * 1024, files: 1 } };

@ApiTags('Sales (sotuv shartnomalari)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@Controller('sales')
export class SalesController {
  constructor(
    private readonly salesService: SalesService,
    private readonly saleUpdate: SaleUpdateService,
  ) {}

  @Roles('owner')
  @OwnerOnly()
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Shartnomani tahrirlash (Faqat owner)',
    description:
      'Narx, boshlangʻich, muddat, birinchi sana, jadval, xaridor ismi va telefoni. Toʻlovlar saqlanadi, jadval va holat qayta hisoblanadi.',
  })
  async updateSale(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Body() dto: UpdateSaleDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.saleUpdate.updateSale(dealershipId, id, dto, actorOf(user));
  }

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

  @OwnerOnly()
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
    @CurrentUser() user?: AuthUser,
  ) {
    // M-3: "avvalgi" sotuv (foyda hisobotiga va xabarlarga kirmaydi) — faqat egasi (POST /sales/legacy bilan bir xil).
    if (dto.is_legacy && isStaffUser(user)) throw forbiddenForStaff();
    return this.salesService.createSale(dealershipId, dto, actorOf(user));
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

  @Roles('owner')
  @OwnerOnly()
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sotuvni bekor qilish (Faqat owner)',
  })
  async cancelSale(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Body() dto: CancelSaleDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.salesService.cancelSale(
      dealershipId,
      id,
      dto.reason,
      dto.refund_amount,
      actorOf(user),
    );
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
    summary: 'Mijoz pasporti va JShShIR ma‘lumotlarini tahrirlash',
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
    @UploadedFile() file?: UploadedImage,
  ) {
    return this.salesService.uploadPassportPhoto(
      dealershipId,
      id,
      file,
      'front',
    );
  }

  @Get(':id/passport-photo')
  @ApiOperation({
    summary: 'Mijoz pasport rasmini olish (Faqat avtorizatsiya bilan)',
    description:
      'Faqat o‘z dilerligiga tegishli sotuvning pasport rasmini qaytaradi.',
  })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  async getPassportPhoto(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    return this.salesService.getPassportPhoto(dealershipId, id, 'front', res);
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
    @UploadedFile() file?: UploadedImage,
  ) {
    return this.salesService.uploadPassportPhoto(
      dealershipId,
      id,
      file,
      'back',
    );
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
    return this.salesService.getPassportPhoto(dealershipId, id, 'back', res);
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
}
