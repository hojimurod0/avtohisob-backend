import { Injectable, Logger } from '@nestjs/common';
import {
  CacheConfig,
  DatabaseConfig,
  Environment,
  FirebaseConfig,
  JwtConfig,

  ServerConfig,
  ThrottlerConfig,
} from './app-config.interface.js';

@Injectable()
export class AppConfigService {
  private readonly logger = new Logger(AppConfigService.name);

  // Cached configuration objects for high-performance zero-overhead access
  private readonly _server: ServerConfig;
  private readonly _database: DatabaseConfig;
  private readonly _jwt: JwtConfig;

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
    // Production'da standart faqat 127.0.0.1 (nginx orqali, S-4); lokalda barcha interfeyslar
    // (veb proksi `localhost` → ::1, telefon LAN orqali ulanadi).
    const host = process.env.HOST?.trim() || (isProd ? '127.0.0.1' : '0.0.0.0');
    const rawAllowedOrigins = process.env.ALLOWED_ORIGINS?.trim();

    // Production'da ALLOWED_ORIGINS berilmasa begona saytlarga ruxsat YO'Q (bo'sh ro'yxat). Veb va admin bitta
    // manzilda (nginx) bo'lgani uchun ularga CORS kerak emas. Hammaga ochish faqat aniq `*` bilan.
    const allowedOrigins =
      rawAllowedOrigins === '*' || (!rawAllowedOrigins && !isProd)
        ? '*'
        : (rawAllowedOrigins ?? '')
            .split(',')
            .map((origin) => origin.trim())
            .filter(Boolean);

    const rawAppUrl = (process.env.APP_URL || process.env.DOMAIN)?.trim();
    const appUrl = rawAppUrl
      ? (rawAppUrl.startsWith('http')
          ? rawAppUrl
          : `https://${rawAppUrl}`
        ).replace(/\/+$/, '')
      : `http://localhost:${port}`;

    this._server = {
      port,
      host,
      nodeEnv,
      isDev,
      isProd,
      appUrl,
      allowedOrigins,
    };

    // 2. Database Configuration
    // Production'da zaxira manzil yo'q: DATABASE_URL unutilsa server boshqa bazaga ulanib qolmasin.
    if (isProd && !process.env.DATABASE_URL?.trim()) {
      throw new Error('DATABASE_URL berilmagan — .env faylini tekshiring');
    }
    const dbUrl =
      process.env.DATABASE_URL?.trim() ||
      'postgresql://postgres:postgres@localhost:5432/avto_hisob_db?schema=public';

    // Ulanish puli: Prisma 7 + pg adapter URL'dagi `connection_limit` ni o'qimaydi, shuning uchun
    // DB_POOL_MAX (yoki URL'dagi connection_limit) shu yerda pg Pool `max` ga beriladi.
    // 2 GB RAM serverda (Postgres ham shu serverda, PM2 bitta jarayon) 10 ta ulanish yetarli.
    let urlPoolLimit: number | undefined;
    try {
      const raw = new URL(dbUrl).searchParams.get('connection_limit');
      urlPoolLimit = raw ? Number(raw) : undefined;
    } catch {
      urlPoolLimit = undefined;
    }
    const poolMax = Math.max(
      1,
      Math.min(
        100,
        this.getNumber(
          'DB_POOL_MAX',
          urlPoolLimit && urlPoolLimit > 0 ? urlPoolLimit : 10,
        ),
      ),
    );

    this._database = {
      url: dbUrl,
      poolMax,
      statementTimeoutMs: Math.max(
        0,
        this.getNumber('DB_STATEMENT_TIMEOUT_MS', 30000),
      ),
    };

    // 3. JWT Configuration
    // Kodga yozilgan zaxira kalitlar faqat lokal ishlab chiqish uchun. Production'da ular hammaga ma'lum
    // bo'lgani uchun ishlatilmaydi — kalit berilmasa yoki zaxirasi bilan bir xil bo'lsa, server ishga tushmaydi.
    const DEV_ACCESS_SECRET =
      'avtohisob_dev_access_secret_CHANGE_ME';
    const DEV_REFRESH_SECRET =
      'avtohisob_dev_refresh_secret_CHANGE_ME';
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

    // 4. Throttler / Rate Limit Configuration
    this._throttler = {
      ttl: this.getNumber('THROTTLE_TTL', 60000),
      limit: this.getNumber('THROTTLE_LIMIT', 100),
    };

    // 5. Caching Configuration
    this._cache = {
      ttl: this.getNumber('CACHE_TTL', 60000),
    };

    // 6. Firebase Configuration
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
