import { Injectable, Logger } from '@nestjs/common';
import {
  CacheConfig,
  DatabaseConfig,
  Environment,
  FirebaseConfig,
  JwtConfig,

  ServerConfig,
  SmsConfig,
  ThrottlerConfig,
} from './app-config.interface.js';

@Injectable()
export class AppConfigService {
  private readonly logger = new Logger(AppConfigService.name);

  // Cached configuration objects for high-performance zero-overhead access
  private readonly _server: ServerConfig;
  private readonly _database: DatabaseConfig;
  private readonly _jwt: JwtConfig;

  private readonly _sms: SmsConfig;
  private readonly _throttler: ThrottlerConfig;
  private readonly _cache: CacheConfig;
  private readonly _firebase: FirebaseConfig;

  constructor() {
    const rawEnv = (process.env.NODE_ENV || 'development').toLowerCase();
    const nodeEnv: Environment =
      rawEnv === 'production'
        ? 'production'
        : rawEnv === 'test'
          ? 'test'
          : 'development';

    const isDev = nodeEnv === 'development';
    const isProd = nodeEnv === 'production';

    // 1. Server Configuration
    const port = this.getNumber('PORT', 4000);
    const rawAllowedOrigins = process.env.ALLOWED_ORIGINS?.trim();

    const allowedOrigins =
      rawAllowedOrigins && rawAllowedOrigins !== '*'
        ? rawAllowedOrigins.split(',').map((origin) => origin.trim())
        : '*';

    const rawAppUrl = (process.env.APP_URL || process.env.DOMAIN)?.trim();
    const appUrl = rawAppUrl
      ? (rawAppUrl.startsWith('http')
          ? rawAppUrl
          : `https://${rawAppUrl}`
        ).replace(/\/+$/, '')
      : isProd
        ? 'https://api.avtodiller.uz'
        : `http://localhost:${port}`;

    this._server = {
      port,
      nodeEnv,
      isDev,
      isProd,
      appUrl,
      allowedOrigins,
    };

    // 2. Database Configuration
    const dbUrl =
      process.env.DATABASE_URL?.trim() ||
      'postgresql://postgres:postgres@localhost:5432/avto_diller_db?schema=public';

    this._database = {
      url: dbUrl,
    };

    // 3. JWT Configuration
    // Kodga yozilgan zaxira kalitlar faqat lokal ishlab chiqish uchun. Production'da ular hammaga ma'lum
    // bo'lgani uchun ishlatilmaydi — kalit berilmasa yoki zaxirasi bilan bir xil bo'lsa, server ishga tushmaydi.
    const DEV_ACCESS_SECRET =
      'avto_diller_super_secure_access_token_secret_key_2026_xyz';
    const DEV_REFRESH_SECRET =
      'avto_diller_super_secure_refresh_token_secret_key_2026_abc';
    const requireSecret = (name: string, devFallback: string): string => {
      const value = process.env[name]?.trim();
      if (!isProd) return value || devFallback;
      if (
        !value ||
        value.length < 32 ||
        value === DEV_ACCESS_SECRET ||
        value === DEV_REFRESH_SECRET
      ) {
        throw new Error(
          `${name} production uchun yaroqsiz: kamida 32 belgili yangi tasodifiy qiymat bering ` +
            `(masalan: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")`,
        );
      }
      return value;
    };

    const accessSecret = requireSecret(
      'JWT_ACCESS_TOKEN_SECRET_KEY',
      DEV_ACCESS_SECRET,
    );

    const accessExpiresIn =
      process.env.JWT_ACCESS_TOKEN_EXPIRES_IN?.trim() || '1d';

    const refreshSecret = requireSecret(
      'JWT_REFRESH_TOKEN_SECRET_KEY',
      DEV_REFRESH_SECRET,
    );
    if (isProd && refreshSecret === accessSecret) {
      throw new Error(
        'JWT_REFRESH_TOKEN_SECRET_KEY va JWT_ACCESS_TOKEN_SECRET_KEY har xil bo‘lishi kerak',
      );
    }

    const refreshExpiresIn =
      process.env.JWT_REFRESH_TOKEN_EXPIRES_IN?.trim() || '30d';

    const refreshExpiresDays = this.getNumber('JWT_REFRESH_TOKEN_DAYS', 30);

    this._jwt = {
      accessTokenSecret: accessSecret,
      accessTokenExpiresIn: accessExpiresIn,
      refreshTokenSecret: refreshSecret,
      refreshTokenExpiresIn: refreshExpiresIn,
      refreshTokenExpiresDays: refreshExpiresDays,
    };


    // 5. SMS Providers Configuration
    const rawProvider = (process.env.SMS_PROVIDER || 'eskiz')
      .trim()
      .toLowerCase();

    const smsProvider: 'eskiz' | 'devsms' =
      rawProvider === 'devsms' ? 'devsms' : 'eskiz';

    this._sms = {
      provider: smsProvider,
      eskizEmail: process.env.ESKIZ_EMAIL?.trim() || '',
      eskizPassword: process.env.ESKIZ_PASSWORD?.trim() || '',
      eskizFrom: process.env.ESKIZ_FROM?.trim() || '4546',
      devsmsToken: process.env.DEVSMS_TOKEN?.trim() || null,
      devsmsServiceName:
        process.env.DEVSMS_SERVICE_NAME?.trim() || 'AvtoDiler',
      devsmsFrom: process.env.DEVSMS_FROM?.trim() || '4546',
    };

    // 6. Throttler / Rate Limit Configuration
    this._throttler = {
      ttl: this.getNumber('THROTTLE_TTL', 60000),
      limit: this.getNumber('THROTTLE_LIMIT', 100),
    };

    // 7. Caching Configuration
    this._cache = {
      ttl: this.getNumber('CACHE_TTL', 60000),
    };

    // 8. Firebase Configuration
    this._firebase = {
      projectId: process.env.FIREBASE_PROJECT_ID?.trim() || '',
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL?.trim() || '',
      privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(
        /\\n/g,
        '\n',
      ),
      serviceAccountPath:
        process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim() || '',
      serviceAccountJson:
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || '',
    };
  }

  get server(): ServerConfig {
    return this._server;
  }

  get database(): DatabaseConfig {
    return this._database;
  }

  get jwt(): JwtConfig {
    return this._jwt;
  }


  get sms(): SmsConfig {
    return this._sms;
  }

  get throttler(): ThrottlerConfig {
    return this._throttler;
  }

  get cache(): CacheConfig {
    return this._cache;
  }

  get firebase(): FirebaseConfig {
    return this._firebase;
  }

  get isDev(): boolean {
    return this._server.isDev;
  }

  get isProd(): boolean {
    return this._server.isProd;
  }

  /**
   * Helper: Read string from environment with fallback
   */
  getString(key: string, defaultValue = ''): string {
    const val = process.env[key];
    return val !== undefined && val !== null && val.trim() !== ''
      ? val.trim()
      : defaultValue;
  }

  /**
   * Helper: Read number from environment with fallback
   */
  getNumber(key: string, defaultValue = 0): number {
    const val = process.env[key];
    if (val === undefined || val === null || val.trim() === '') {
      return defaultValue;
    }
    const parsed = Number(val);
    return isNaN(parsed) ? defaultValue : parsed;
  }

  /**
   * Helper: Read boolean from environment with fallback
   */
  getBoolean(key: string, defaultValue = false): boolean {
    const val = process.env[key];
    if (val === undefined || val === null || val.trim() === '') {
      return defaultValue;
    }
    const lower = val.trim().toLowerCase();
    return lower === 'true' || lower === '1' || lower === 'yes';
  }

  /**
   * Helper: Parse duration string (e.g., '15m', '1h', '7d', '30s') to seconds
   */
  parseDurationToSeconds(duration: string, fallbackSeconds = 3600): number {
    if (!duration || typeof duration !== 'string') return fallbackSeconds;
    const match = duration.match(/^(\d+)([smhd])$/i);
    if (!match) return fallbackSeconds;
    const value = parseInt(match[1], 10);
    const unit = match[2].toLowerCase();

    switch (unit) {
      case 's':
        return value;
      case 'm':
        return value * 60;
      case 'h':
        return value * 3600;
      case 'd':
        return value * 86400;
      default:
        return fallbackSeconds;
    }
  }
}
