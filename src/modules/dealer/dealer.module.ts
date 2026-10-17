import { Module } from '@nestjs/common';
import { DealerService } from './dealer.service.js';
import { DealerController } from './dealer.controller.js';
import { PrismaModule } from '../prisma/prisma.module.js';

@Module({
  imports: [PrismaModule],
  controllers: [DealerController],
  providers: [DealerService],
  exports: [DealerService],
})
export class DealerModule {}
