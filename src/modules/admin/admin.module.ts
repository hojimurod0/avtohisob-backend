import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminAuthService } from './admin-auth.service.js';
import { adminConfig } from './admin-config.js';
import { AdminController } from './admin.controller.js';
import { AdminGuard } from './admin.guard.js';
import { AdminService } from './admin.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [AdminController],
  providers: [AdminAuthService, AdminService, AdminGuard],
})
export class AdminModule implements OnModuleInit {
  onModuleInit() {
    const cfg = adminConfig();
    const logger = new Logger('Admin');
    if (cfg.enabled) {
      logger.log(
        `Admin API yoqilgan (/api/v1/admin)${cfg.allowedIps.length ? `, faqat IP: ${cfg.allowedIps.join(', ')}` : ''}`,
      );
    } else {
      logger.log(`Admin API o'chiq (/api/v1/admin → 404): ${cfg.reason}`);
    }
  }
}
