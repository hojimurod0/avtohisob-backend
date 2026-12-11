import { Module } from '@nestjs/common';
import { SalesController } from './sales.controller.js';
import { SalesService } from './sales.service.js';
import { SaleUpdateService } from './sales-update.js';
import { FirebaseModule } from '../firebase/firebase.module.js';

@Module({
  imports: [FirebaseModule],
  controllers: [SalesController],
  providers: [SalesService, SaleUpdateService],
  exports: [SalesService],
})
export class SalesModule {}
