import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule } from '../config/config.module.js';
import { AppConfigService } from '../config/app-config.service.js';
import { TokenService } from './services/token.service.js';
import { SaleSummaryService } from './services/sale-summary.service.js';
import { SmsService } from './services/sms.service.js';
import { DevSmsService } from './services/dev-sms.service.js';
import { PassportStorageService } from './services/passport-storage.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { RolesGuard } from './guards/roles.guard.js';

@Global()
@Module({
  imports: [
    ConfigModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        secret: config.jwt.accessTokenSecret,
        signOptions: {
          expiresIn: config.jwt.accessTokenExpiresIn as any,
        },
      }),
    }),
  ],
  providers: [
    TokenService,
    SaleSummaryService,
    SmsService,
    DevSmsService,
    PassportStorageService,
    JwtStrategy,
    RolesGuard,
  ],
  exports: [
    JwtModule,
    PassportModule,
    TokenService,
    SaleSummaryService,
    SmsService,
    DevSmsService,
    PassportStorageService,
    JwtStrategy,
    RolesGuard,
  ],
})
export class CommonModule {}
