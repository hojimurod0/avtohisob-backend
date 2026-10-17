import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule } from './config/config.module.js';
import { AppConfigService } from './config/app-config.service.js';
import { PrismaModule } from './modules/prisma/prisma.module.js';
import { CommonModule } from './common/common.module.js';
import { FirebaseModule } from './modules/firebase/firebase.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { UserModule } from './modules/user/user.module.js';
import { BrandModule } from './modules/brand/brand.module.js';
import { DealerModule } from './modules/dealer/dealer.module.js';
import { CarListingModule } from './modules/car-listing/car-listing.module.js';
import { InquiryModule } from './modules/inquiry/inquiry.module.js';
import { ReviewModule } from './modules/review/review.module.js';

@Module({
  imports: [
    ConfigModule,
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
    UserModule,
    BrandModule,
    DealerModule,
    CarListingModule,
    InquiryModule,
    ReviewModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
