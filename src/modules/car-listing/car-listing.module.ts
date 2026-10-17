import { Module } from '@nestjs/common';
import { CarListingService } from './car-listing.service.js';
import { CarListingController } from './car-listing.controller.js';
import { PrismaModule } from '../prisma/prisma.module.js';

@Module({
  imports: [PrismaModule],
  controllers: [CarListingController],
  providers: [CarListingService],
  exports: [CarListingService],
})
export class CarListingModule {}
