import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UnauthorizedException, HttpException, HttpStatus } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';

describe('AuthService (AvtoDiler PIN Login & Lockout)', () => {
  let authService: AuthService;
  let mockPrisma: any;
  let mockTokenService: any;

  beforeEach(() => {
    mockPrisma = {
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      dealership: {
        create: vi.fn(),
      },
      refreshToken: {
        create: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      deviceToken: {
        deleteMany: vi.fn(),
      },
      $transaction: vi.fn((cb) => cb(mockPrisma)),
    };

    mockTokenService = {
      generateTokens: vi.fn().mockResolvedValue({
        access_token: 'mock_access_token',
        refresh_token: 'mock_refresh_token',
        expires_in: 86400,
      }),
      verifyRefreshToken: vi.fn(),
    };

    authService = new AuthService(mockPrisma, mockTokenService);
  });

  it('should successfully log in with phone and 4-digit PIN', async () => {
    const passwordHash = await bcrypt.hash('7777', 10);
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 1,
      dealershipId: 1,
      name: 'Hojimurod',
      phone: '+998940090356',
      passwordHash,
      role: 'OWNER',
      isActive: true,
      failedAttempts: 0,
      lockedUntil: null,
      dealership: {
        id: 1,
        name: 'Avto Lux',
      },
    });

    const result = await authService.login({
      phone: '+998940090356',
      password: '7777',
    });

    expect(result.id).toBe(1);
    expect(result.role).toBe('owner');
    expect(result.dealership_name).toBe('Avto Lux');
    expect(result.token).toBe('mock_access_token');
    expect(result.refresh_token).toBe('mock_refresh_token');
  });

  it('should reject login if PIN is wrong and increment failed attempts', async () => {
    const passwordHash = await bcrypt.hash('7777', 10);
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 1,
      dealershipId: 1,
      phone: '+998940090356',
      passwordHash,
      role: 'OWNER',
      isActive: true,
      failedAttempts: 2,
      lockedUntil: null,
      dealership: { id: 1, name: 'Avto Lux' },
    });

    await expect(
      authService.login({
        phone: '+998940090356',
        password: '0000',
      }),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { failedAttempts: 3, lockedUntil: null },
    });
  });

  it('should lock account for 15 minutes after 5 failed attempts (HTTP 429)', async () => {
    const passwordHash = await bcrypt.hash('7777', 10);
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 1,
      dealershipId: 1,
      phone: '+998940090356',
      passwordHash,
      role: 'OWNER',
      isActive: true,
      failedAttempts: 4,
      lockedUntil: null,
      dealership: { id: 1, name: 'Avto Lux' },
    });

    try {
      await authService.login({
        phone: '+998940090356',
        password: '0000',
      });
      expect.fail('Should have thrown 429');
    } catch (err: any) {
      expect(err).toBeInstanceOf(HttpException);
      expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }

    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1 },
        data: expect.objectContaining({
          failedAttempts: 5,
        }),
      }),
    );
  });
});
