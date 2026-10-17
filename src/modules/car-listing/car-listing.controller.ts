import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import * as fs from 'fs';
import type { Request } from 'express';
import { CarListingService } from './car-listing.service.js';
import { CreateCarListingDto } from './dto/create-car-listing.dto.js';
import { FilterCarListingDto } from './dto/filter-car-listing.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';

const CAR_UPLOAD_DIR = './uploads/cars';
if (!fs.existsSync(CAR_UPLOAD_DIR)) {
  fs.mkdirSync(CAR_UPLOAD_DIR, { recursive: true });
}

@ApiTags('Car Listings (Avtomobillar savdosi va eʼlonlar)')
@Controller('cars')
export class CarListingController {
  constructor(private readonly carListingService: CarListingService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Avtomobillar roʻyxati va kengaytirilgan qidiruv (Filter & Search)',
    description: 'Marka, model, narx oraligʻi, yil, yoqilgʻi turi, diler va boshqa filtrlar boʻyicha.',
  })
  async getListings(@Query() query: FilterCarListingDto) {
    return this.carListingService.getListings(query);
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    summary: 'Bitta avtomobil eʼloni toʻliq maʼlumotlari',
    description: 'Eʼlon sahifasi ochilganda koʻrishlar soni avtomatik oshiriladi.',
  })
  async getListingById(@Param('id') id: string) {
    return this.carListingService.getListingById(id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Yangi avtomobil eʼloni joylashtirish',
  })
  @ResponseMessage('car.listing_created')
  async createListing(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateCarListingDto,
  ) {
    return this.carListingService.createListing(userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Post(':id/images')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Avtomobil eʼloniga bir nechta fotosurat yuklash (koʻpi bilan 10 ta)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        images: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
        },
      },
    },
  })
  @UseInterceptors(
    FilesInterceptor('images', 10, {
      storage: diskStorage({
        destination: CAR_UPLOAD_DIR,
        filename: (req, file, callback) => {
          const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
          const ext = extname(file.originalname);
          callback(null, `car-${uniqueSuffix}${ext}`);
        },
      }),
      limits: { fileSize: 10 * 1024 * 1024 }, // 10MB per image
      fileFilter: (req, file, callback) => {
        if (!file.mimetype.match(/\/(jpg|jpeg|png|webp)$/)) {
          return callback(
            new BadRequestException({
              code: 'INVALID_IMAGE_FORMAT',
              message:
                'Faqat jpg, jpeg, png yoki webp formatidagi rasmlar ruxsat etiladi',
            }),
            false,
          );
        }
        callback(null, true);
      },
    }),
  )
  @ResponseMessage('common.updated_success')
  async uploadCarImages(
    @CurrentUser('id') userId: string,
    @Param('id') listingId: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Req() req: Request,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException({
        code: 'FILES_REQUIRED',
        message: 'Kamida bitta rasm fayli yuklanishi shart',
      });
    }

    const host = req.get('host');
    const protocol = req.protocol;
    const imageUrls = files.map(
      (f) => `${protocol}://${host}/uploads/cars/${f.filename}`,
    );

    return this.carListingService.addCarImages(userId, listingId, imageUrls);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Avtomobil eʼlonini oʻchirish',
  })
  @ResponseMessage('car.listing_deleted')
  async deleteListing(
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: string,
    @Param('id') id: string,
  ) {
    return this.carListingService.deleteListing(userId, id, role);
  }
}
