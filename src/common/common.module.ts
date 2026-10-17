import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule } from '../config/config.module.js';
import { AppConfigService } from '../config/app-config.service.js';
import { TokenService } from './services/token.service.js';
import { SmsService } from './services/sms.service.js';
import { DevSmsService } from './services/dev-sms.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { I18nModule } from './i18n/i18n.module.js';

@Global()
@Module({
  imports: [
    ConfigModule,
    I18nModule,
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
    SmsService,
    DevSmsService,
    JwtStrategy,
  ],
  exports: [
    JwtModule,
    PassportModule,
    TokenService,
    SmsService,
    DevSmsService,
    JwtStrategy,
    I18nModule,
  ],
})
export class CommonModule {}
