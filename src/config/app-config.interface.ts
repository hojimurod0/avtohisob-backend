export type Environment = 'development' | 'production' | 'test';

export interface ServerConfig {
  port: number;
  /** Tinglanadigan interfeys (`HOST`). Production'da standart `127.0.0.1` (faqat nginx orqali), lokalda `0.0.0.0`. */
  host: string;
  nodeEnv: Environment;
  isDev: boolean;
  isProd: boolean;
  appUrl: string;
  allowedOrigins: string | string[];
}

export interface DatabaseConfig {
  url: string;
  /** Ulanishlar puli hajmi (pg Pool `max`). */
  poolMax: number;
  /** Bitta SQL so'rovining eng uzoq vaqti (ms); 0 — cheklanmagan. */
  statementTimeoutMs: number;
}

export interface JwtConfig {
  accessTokenSecret: string;
  accessTokenExpiresIn: string;
  refreshTokenSecret: string;
  refreshTokenExpiresIn: string;
  refreshTokenExpiresDays: number;
}

export interface ThrottlerConfig {
  ttl: number; // in milliseconds
  limit: number;
}

export interface CacheConfig {
  ttl: number; // in milliseconds
}

export interface FirebaseConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  serviceAccountPath: string;
  serviceAccountJson: string;
}
