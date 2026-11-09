import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { OverheadsController } from './overheads.controller.js';
import { OverheadsService } from './overheads.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [OverheadsController],
  providers: [OverheadsService],
})
export class OverheadsModule {}
