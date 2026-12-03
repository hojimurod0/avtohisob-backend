import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StaffResponseInterceptor } from '../../common/interceptors/staff-response.interceptor.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [StaffController],
  providers: [
    StaffService,
    // Xodim javoblaridan tannarx/foyda maydonlarini olib tashlash (barcha yo'llar uchun).
    { provide: APP_INTERCEPTOR, useClass: StaffResponseInterceptor },
  ],
})
export class StaffModule {}
