import crypto from 'crypto';
import type { Dealership } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { TokenService } from '../../common/services/token.service.js';

/** Refresh token amal qilish muddati: 30 kun. */
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Tokenga yoziladigan parol versiyasi: parol oxirgi almashgan payt (ms), hech almashmagan bo'lsa 0. */
export function passwordVersion(changedAt?: Date | null): number {
  return changedAt ? changedAt.getTime() : 0;
}

/**
 * Parol almashgandan keyin eski tokenmi.
 * Yangi tokenlarda `pv` aniq taqqoslanadi (bir soniya ichida berilgan eski token ham yopiladi);
 * `pv` siz eski tokenlar uchun avvalgidek `iat` (soniya) bo'yicha.
 */
export function isTokenRevokedByPasswordChange(
  payload: { pv?: number; iat?: number },
  changedAt: Date | null | undefined,
): boolean {
  if (!changedAt) return false;
  if (typeof payload.pv === 'number') return payload.pv < changedAt.getTime();
  return Number(payload.iat || 0) < Math.floor(changedAt.getTime() / 1000);
}

/** Bazada refresh tokenning o'zi emas, faqat SHA-256 xeshi saqlanadi. */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Ishonchli qurilma (S-1): login so'rovidagi refresh token bazada bor, bekor qilinmagan, muddati o'tmagan
 * va aynan shu telefon raqami akkauntiga (egasi yoki xodim) tegishli. Bunday qurilma raqam blokidan ozod —
 * begona odam xato PIN'lar bilan egasini bloklab qo'ya olmaydi.
 */
export async function isTrustedDevice(
  prisma: Pick<PrismaService, 'refreshToken'>,
  refreshToken: string | undefined,
  phone: string,
  now: number,
): Promise<boolean> {
  if (!refreshToken) return false;
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(refreshToken) },
    include: {
      dealership: { select: { phone: true } },
      staff: { select: { phone: true } },
    },
  });
  if (!stored || stored.revokedAt || stored.expiresAt.getTime() < now) {
    return false;
  }
  const owner = stored.staffId ? stored.staff?.phone : stored.dealership?.phone;
  return owner === phone;
}

/**
 * Yangi access/refresh juftligini chiqarib, refresh token xeshini bazaga yozadi.
 * `expiresAt` berilmasa, tokenlar chiqqandan keyin 30 kun hisoblanadi.
 */
export async function issueSession(
  prisma: PrismaService,
  tokenService: TokenService,
  dealership: Pick<Dealership, 'id' | 'phone'> & {
    passwordChangedAt?: Date | null;
  },
  role: string,
  expiresAt?: Date,
) {
  const tokens = await tokenService.generateTokens({
    sub: dealership.id,
    phone: dealership.phone,
    role,
    dealership_id: dealership.id,
    pv: passwordVersion(dealership.passwordChangedAt),
  });

  await prisma.refreshToken.create({
    data: {
      dealershipId: dealership.id,
      tokenHash: hashToken(tokens.refresh_token),
      expiresAt: expiresAt ?? new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    },
  });

  return tokens;
}
