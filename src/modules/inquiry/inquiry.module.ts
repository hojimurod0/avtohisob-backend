import { Module } from '@nestjs/common';
import { InquiryService } from './inquiry.service.js';
import { InquiryController } from './inquiry.controller.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { FirebaseModule } from '../firebase/firebase.module.js';

@Module({
  imports: [PrismaModule, FirebaseModule],
  controllers: [InquiryController],
  providers: [InquiryService],
  exports: [InquiryService],
})
export class InquiryModule {}
