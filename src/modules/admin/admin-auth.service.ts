import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { createHash, timingSafeEqual } from 'crypto';
import {
  LOCK_DURATION_MS,
  type PhoneAttemptState,
  lockedUntilOf,
  recordFailure,
  remainingLockMinutes,
  tooManyAttempts,
} from '../auth/auth-lockout.js';
import {
  ADMIN_JWT_AUDIENCE,
  ADMIN_TOKEN_TTL_SEC,
  ADMIN_TOKEN_TYPE,
  adminConfig,
} from './admin-config.js';

/** Admin kirishi: IP bo'yicha 5 xato urinish → 15 daqiqa blok (xotirada). */
export const MAX_ADMIN_LOGIN_FAILURES = 5;
export const adminLoginAttemptsMap = new Map<string, PhoneAttemptState>();

export interface AdminTokenPayload {
  sub: string;
  typ: typeof ADMIN_TOKEN_TYPE;
}

/** Bir xil uzunlikka keltirib, vaqtga qarab taxmin qilib bo'lmaydigan solishtirish. */
function sameText(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}

export function adminUnauthorized() {
  return new UnauthorizedException({
    code: 'ADMIN_UNAUTHORIZED',
    message: 'Admin sessiyasi tugagan yoki yaroqsiz. Qayta kiring',
  });
}

@Injectable()
export class AdminAuthService {
  private readonly logger = new Logger('AdminAuth');
  private readonly jwt = new JwtService();

  async login(login: string, password: string, ip: string) {
    const cfg = adminConfig();
    const now = Date.now();

    const lock = lockedUntilOf(adminLoginAttemptsMap, ip, now);
    if (lock) {
      throw tooManyAttempts(
        `Juda koʻp xato urinishlar. ${remainingLockMinutes(lock, now)} daqiqadan soʻng qayta urinib koʻring`,
      );
    }
    // Urinish tekshiruvdan oldin band qilinadi: parallel so'rovlar bilan chegaradan oshib bo'lmaydi.
    const limitHit = recordFailure(
      adminLoginAttemptsMap,
      ip,
      MAX_ADMIN_LOGIN_FAILURES,
      now,
    );

    // bcrypt har doim ishlaydi — login noto'g'riligini javob vaqtidan bilib bo'lmasin.
    const passwordOk = await bcrypt.compare(password, cfg.passwordHash);
    const ok = sameText(login.trim(), cfg.login) && passwordOk;

    if (!ok) {
      this.logger.warn(`Admin kirish xatosi (ip=${ip})`);
      if (limitHit) {
        throw tooManyAttempts(
          `Juda koʻp xato urinishlar. ${Math.round(LOCK_DURATION_MS / 60000)} daqiqadan soʻng qayta urinib koʻring`,
        );
      }
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Login yoki parol notoʻgʻri',
      });
    }

    // Admin bitta: to'g'ri kirishdan keyin shu IP'ning xato hisobi nolga tushadi.
    adminLoginAttemptsMap.delete(ip);
    this.logger.log(`Admin kirdi (ip=${ip})`);

    const payload: AdminTokenPayload = { sub: cfg.login, typ: ADMIN_TOKEN_TYPE };
    const access_token = await this.jwt.signAsync(payload, {
      secret: cfg.jwtSecret,
      algorithm: 'HS256',
      audience: ADMIN_JWT_AUDIENCE,
      expiresIn: ADMIN_TOKEN_TTL_SEC,
    });
    return { access_token, expires_in: ADMIN_TOKEN_TTL_SEC };
  }

  /** Admin tokenini tekshiradi; yaroqsiz, muddati o'tgan yoki diler tokeni bo'lsa — 401 ADMIN_UNAUTHORIZED. */
  async verify(token: string): Promise<AdminTokenPayload> {
    const cfg = adminConfig();
    try {
      const p = await this.jwt.verifyAsync<AdminTokenPayload>(token, {
        secret: cfg.jwtSecret,
        algorithms: ['HS256'],
        audience: ADMIN_JWT_AUDIENCE,
      });
      if (p?.typ !== ADMIN_TOKEN_TYPE || p.sub !== cfg.login) {
        throw adminUnauthorized();
      }
      return p;
    } catch {
      throw adminUnauthorized();
    }
  }
}
