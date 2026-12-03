import { CacheModule } from '@nestjs/cache-manager';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { CustomThrottlerGuard } from './common/guards/custom-throttler.guard.js';
import { CommonModule } from './common/common.module.js';
import { AppConfigService } from './config/app-config.service.js';
import { ConfigModule } from './config/config.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CarsModule } from './modules/cars/cars.module.js';
import { ClientsModule } from './modules/clients/clients.module.js';
import { DevicesModule } from './modules/devices/devices.module.js';
import { FirebaseModule } from './modules/firebase/firebase.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { PrismaModule } from './modules/prisma/prisma.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { SalesModule } from './modules/sales/sales.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { OverheadsModule } from './modules/overheads/overheads.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { PublicLinksModule } from './modules/public-links/public-links.module.js';
import { Module } from '@nestjs/common';

@Module({
  imports: [
    ConfigModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => [
        {
          name: 'default',
          ttl: config.throttler.ttl,
          limit: config.throttler.limit,
        },
      ],
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      imports: [ConfigModule],
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        ttl: config.cache.ttl,
      }),
    }),
    PrismaModule,
    CommonModule,
    FirebaseModule,
    HealthModule,
    AuthModule,
    CarsModule,
    SalesModule,
    PaymentsModule,
    ClientsModule,
    ReportsModule,
    SettingsModule,
    OverheadsModule,
    DevicesModule,
    NotificationsModule,
    AdminModule,
    StaffModule,
    PublicLinksModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: CustomThrottlerGuard,
    },
  ],
})
export class AppModule {}
