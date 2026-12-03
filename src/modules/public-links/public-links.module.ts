import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import {
  PublicSaleController,
  SalePublicLinkController,
} from './public-links.controller.js';
import { PublicLinksService } from './public-links.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [SalePublicLinkController, PublicSaleController],
  providers: [PublicLinksService],
})
export class PublicLinksModule {}
