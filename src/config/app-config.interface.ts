export type Environment = 'development' | 'production' | 'test';

export interface ServerConfig {
  port: number;
  nodeEnv: Environment;
  isDev: boolean;
  isProd: boolean;
  appUrl: string;
  allowedOrigins: string | string[];
}

export interface DatabaseConfig {
  url: string;
}

export interface JwtConfig {
  accessTokenSecret: string;
  accessTokenExpiresIn: string;
  refreshTokenSecret: string;
  refreshTokenExpiresIn: string;
  refreshTokenExpiresDays: number;
}

export interface OtpConfig {
  codeLength: number;
  maxPerHour: number;
  maxVerifyAttempts: number;
  expiresSeconds: number;
  resendIntervalSeconds: number;
}

export interface SmsConfig {
  provider: 'eskiz' | 'devsms';
  eskizEmail: string;
  eskizPassword: string;
  eskizFrom: string;
  devsmsToken: string | null;
  devsmsServiceName: string;
  devsmsFrom: string;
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
