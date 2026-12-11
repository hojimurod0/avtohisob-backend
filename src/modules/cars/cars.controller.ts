import {
  CurrentActor,
  OwnerOnly,
} from '../../common/decorators/staff-access.decorator.js';
import type { Actor } from '../../common/helpers/staff-access.helper.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiBody,
  ApiConsumes,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { UploadedImage } from '../../common/services/passport-storage.service.js';
import { CarsService } from './cars.service.js';
import { CreateCarDto } from './dto/create-car.dto.js';
import { UpdateCarDto } from './dto/update-car.dto.js';
import { GetCarsDto } from './dto/get-cars.dto.js';
import { GetExpensesDto } from './dto/get-expenses.dto.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import { PaginatedCarsResponseDto } from './dto/cars-response.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';

const PASSPORT_UPLOAD = { limits: { fileSize: 8 * 1024 * 1024, files: 1 } };

@ApiTags('Cars (mashinalar)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@Controller()
export class CarsController {
  constructor(private readonly carsService: CarsService) {}

  @Get('cars')
  @ApiOperation({
    summary: 'Mashinalar roʻyxati va qidiruv (sahifalangan)',
    description: 'Barcha mashinalarni page va limit orqali sahifalab olish.',
  })
  @ApiOkResponse({
    type: PaginatedCarsResponseDto,
    description: 'Sahifalangan mashinalar roʻyxati',
  })
  async getCars(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: GetCarsDto,
  ) {
    return this.carsService.getCars(dealershipId, query);
  }

  @Get('cars/:id')
  @ApiOperation({ summary: 'Bitta mashina maʼlumotlari' })
  async getCarById(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.carsService.getCarById(dealershipId, id);
  }

  @Post('cars')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Omborga yangi mashina qoʻshish' })
  async createCar(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: CreateCarDto,
    @CurrentActor() actor?: Actor,
  ) {
    return this.carsService.createCar(dealershipId, dto, actor);
  }

  @Put('cars/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mashinani tahrirlash (faqat stock)' })
  async updateCar(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCarDto,
    @CurrentActor() actor?: Actor,
  ) {
    return this.carsService.updateCar(dealershipId, id, dto, actor);
  }

  @Roles('owner')
  @OwnerOnly()
  @Delete('cars/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mashinani oʻchirish (faqat stock va owner)' })
  async deleteCar(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.carsService.deleteCar(dealershipId, id);
  }

  @Get('cars/:id/expenses')
  @ApiOperation({ summary: 'Mashina xarajatlari roʻyxati' })
  async getExpenses(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.carsService.getExpenses(dealershipId, id);
  }

  @Get('expenses')
  @ApiOperation({
    summary: 'Bir nechta mashina xarajatlari (bitta soʻrovda)',
    description:
      '?car_ids=a,b,c — koʻpi bilan 200 ta. Boshqa diler yoki oʻchirilgan mashinalar xarajati qaytmaydi.',
  })
  async getExpensesForCars(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: GetExpensesDto,
  ) {
    return this.carsService.getExpensesForCars(dealershipId, query.car_ids);
  }

  @Post('cars/:id/expenses')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Mashinaga xarajat qoʻshish',
    description:
      '"Mashina olingan narxi" nomli xarajat — olingan narx (tannarx asosi).',
  })
  async addExpense(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Body() dto: CreateExpenseDto,
    @CurrentActor() actor?: Actor,
  ) {
    return this.carsService.addExpense(dealershipId, id, dto, actor);
  }

  @OwnerOnly()
  @Delete('expenses/:expenseId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xarajatni oʻchirish' })
  async deleteExpense(
    @CurrentDealershipId() dealershipId: string,
    @Param('expenseId') expenseId: string,
    @CurrentActor() actor?: Actor,
  ) {
    return this.carsService.deleteExpense(dealershipId, expenseId, actor);
  }

  @Post('cars/:id/passport-photo')
  @UseInterceptors(FileInterceptor('photo', PASSPORT_UPLOAD))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        photo: {
          type: 'string',
          format: 'binary',
          description:
            'Sotuvchi pasport old tomon rasmi (JPEG, PNG, WebP — maks 8MB)',
        },
      },
      required: ['photo'],
    },
  })
  @ApiOperation({
    summary: 'Sotuvchi pasportining old tomon rasmini yuklash',
    description:
      'Faqat JPEG, PNG, WebP formatda va 8 MB gacha. Qayta yuklanganda eski rasm almashtiriladi.',
  })
  async uploadPassportPhoto(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @UploadedFile() file?: UploadedImage,
  ) {
    return this.carsService.uploadSellerPassportPhoto(
      dealershipId,
      id,
      file,
      'front',
    );
  }

  @Get('cars/:id/passport-photo')
  @ApiOperation({
    summary:
      'Sotuvchi pasportining old tomon rasmini olish (Faqat avtorizatsiya bilan)',
    description:
      'Faqat o‘z dilerligiga tegishli mashinaning sotuvchi pasport old tomon rasmini qaytaradi.',
  })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  async getPassportPhoto(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    return this.carsService.getSellerPassportPhoto(
      dealershipId,
      id,
      'front',
      res,
    );
  }

  @Post('cars/:id/passport-photo-back')
  @UseInterceptors(FileInterceptor('photo', PASSPORT_UPLOAD))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        photo: {
          type: 'string',
          format: 'binary',
          description:
            'Sotuvchi pasport orqa tomon rasmi (JPEG, PNG, WebP — maks 8MB)',
        },
      },
      required: ['photo'],
    },
  })
  @ApiOperation({
    summary: 'Sotuvchi pasportining orqa tomon rasmini yuklash',
    description:
      'Faqat JPEG, PNG, WebP formatda va 8 MB gacha. Qayta yuklanganda eski rasm almashtiriladi.',
  })
  async uploadPassportPhotoBack(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @UploadedFile() file?: UploadedImage,
  ) {
    return this.carsService.uploadSellerPassportPhoto(
      dealershipId,
      id,
      file,
      'back',
    );
  }

  @Get('cars/:id/passport-photo-back')
  @ApiOperation({
    summary:
      'Sotuvchi pasportining orqa tomon rasmini olish (Faqat avtorizatsiya bilan)',
    description:
      'Faqat o‘z dilerligiga tegishli mashinaning sotuvchi pasport orqa tomon rasmini qaytaradi.',
  })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  async getPassportPhotoBack(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    return this.carsService.getSellerPassportPhoto(
      dealershipId,
      id,
      'back',
      res,
    );
  }
}
