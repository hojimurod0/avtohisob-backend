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
  Put,
  Req,
  UploadedFile,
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
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import * as fs from 'fs';
import type { Request } from 'express';
import { UserService } from './user.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UpdateFcmTokenDto } from './dto/update-fcm-token.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';

const UPLOAD_DIR = './uploads/avatars';
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

@ApiTags('User Profile & Favorites')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('profile')
  @ApiOperation({
    summary: 'Profil maʼlumotlarini olish',
    description: 'Foydalanuvchining shaxsiy maʼlumotlari va statistikasi.',
  })
  async getProfile(@CurrentUser('id') userId: string) {
    return this.userService.getProfile(userId);
  }

  @Put('profile')
  @ApiOperation({
    summary: 'Profil maʼlumotlarini yangilash',
    description: 'Ism va elektron pochtani yangilash.',
  })
  @ResponseMessage('common.updated_success')
  async updateProfile(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.userService.updateProfile(userId, dto);
  }

  @Post('avatar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Avatar rasmini yuklash',
    description: 'Foydalanuvchi profil rasmini serverga yuklash.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: UPLOAD_DIR,
        filename: (req, file, callback) => {
          const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
          const ext = extname(file.originalname);
          callback(null, `avatar-${uniqueSuffix}${ext}`);
        },
      }),
      limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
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
  async uploadAvatar(
    @CurrentUser('id') userId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: 'FILE_REQUIRED',
        message: 'Rasm fayli yuklanishi shart',
      });
    }

    const fileUrl = `${req.protocol}://${req.get('host')}/uploads/avatars/${file.filename}`;
    return this.userService.updateAvatar(userId, fileUrl);
  }

  @Post('fcm-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'FCM tokenni yangilash',
    description: 'Push bildirishnomalar uchun token saqlash.',
  })
  @ResponseMessage('common.updated_success')
  async updateFcmToken(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateFcmTokenDto,
  ) {
    return this.userService.updateFcmToken(userId, dto);
  }

  @Get('favorites')
  @ApiOperation({
    summary: 'Saqlangan avtomobillar roʻyxati',
    description: 'Foydalanuvchi yoqtirgan eʼlonlar.',
  })
  async getFavorites(@CurrentUser('id') userId: string) {
    return this.userService.getFavorites(userId);
  }

  @Post('favorites/:carId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Avtomobilni saqlanganlarga qoʻshish',
  })
  @ResponseMessage('car.favorite_added')
  async addFavorite(
    @CurrentUser('id') userId: string,
    @Param('carId') carId: string,
  ) {
    return this.userService.addFavorite(userId, carId);
  }

  @Delete('favorites/:carId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Avtomobilni saqlanganlardan oʻchirish',
  })
  @ResponseMessage('car.favorite_removed')
  async removeFavorite(
    @CurrentUser('id') userId: string,
    @Param('carId') carId: string,
  ) {
    return this.userService.removeFavorite(userId, carId);
  }

  @Delete('account')
  @ApiOperation({
    summary: 'Akkauntni butunlay oʻchirish',
  })
  @ResponseMessage('common.deleted_success')
  async deleteAccount(@CurrentUser('id') userId: string) {
    return this.userService.deleteAccount(userId);
  }
}
