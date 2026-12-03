import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import type { UploadedImage } from '../../common/services/passport-storage.service.js';
import { CarPhotosService } from './car-photos.service.js';

const PHOTO_UPLOAD = { limits: { fileSize: 8 * 1024 * 1024, files: 1 } };

@ApiTags('Cars (mashinalar)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@Controller()
export class CarPhotosController {
  constructor(private readonly photos: CarPhotosService) {}

  @Get('cars/:id/photos')
  @ApiOperation({ summary: 'Mashina rasmlari roʻyxati (tartib boʻyicha)' })
  list(@CurrentDealershipId() dealershipId: string, @Param('id') id: string) {
    return this.photos.list(dealershipId, id);
  }

  @Post('cars/:id/photos')
  @UseInterceptors(FileInterceptor('photo', PHOTO_UPLOAD))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        photo: { type: 'string', format: 'binary', description: 'JPEG, PNG, WebP — maks 8MB' },
      },
      required: ['photo'],
    },
  })
  @ApiOperation({ summary: 'Mashinaga rasm qoʻshish (eng koʻpi 8 ta)' })
  add(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @UploadedFile() file?: UploadedImage,
  ) {
    return this.photos.add(dealershipId, id, file);
  }

  @Get('cars/:id/photos/:photoId')
  @ApiOperation({ summary: 'Mashina rasmini olish (faqat avtorizatsiya bilan)' })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  send(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Param('photoId') photoId: string,
    @Res() res: Response,
  ) {
    return this.photos.send(dealershipId, id, photoId, res);
  }

  @Delete('cars/:id/photos/:photoId')
  @ApiOperation({ summary: 'Mashina rasmini oʻchirish' })
  remove(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Param('photoId') photoId: string,
  ) {
    return this.photos.remove(dealershipId, id, photoId);
  }
}
