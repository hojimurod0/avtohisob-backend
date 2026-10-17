import { Injectable, Logger } from '@nestjs/common';
import { DevicePlatform } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { RegisterDeviceDto } from './dto/register-device.dto.js';

@Injectable()
export class DevicesService {
  private readonly logger = new Logger(DevicesService.name);

  constructor(private readonly prisma: PrismaService) {}

  async registerDevice(userId: number, dto: RegisterDeviceDto) {
    const platform =
      dto.platform === 'ios' ? DevicePlatform.IOS : DevicePlatform.ANDROID;

    const device = await this.prisma.deviceToken.upsert({
      where: { token: dto.token },
      update: {
        userId,
        platform,
        appVersion: dto.app_version || null,
        lastSeenAt: new Date(),
      },
      create: {
        userId,
        token: dto.token,
        platform,
        appVersion: dto.app_version || null,
        lastSeenAt: new Date(),
      },
    });

    this.logger.log(`Device registered: user ${userId}, platform: ${platform}`);
    return {
      registered: true,
      token: device.token,
    };
  }

  async removeDevice(token: string) {
    const result = await this.prisma.deviceToken.deleteMany({
      where: { token },
    });

    return {
      removed: result.count > 0,
    };
  }

  async getDealershipTokens(
    dealershipId: number,
    excludeUserId?: number,
  ): Promise<string[]> {
    const tokens = await this.prisma.deviceToken.findMany({
      where: {
        user: {
          dealershipId,
          isActive: true,
          ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
        },
      },
      select: { token: true },
    });

    return tokens.map((t) => t.token);
  }

  async getOwnerTokens(dealershipId: number): Promise<string[]> {
    const tokens = await this.prisma.deviceToken.findMany({
      where: {
        user: {
          dealershipId,
          isActive: true,
          role: 'OWNER',
        },
      },
      select: { token: true },
    });

    return tokens.map((t) => t.token);
  }

  async removeInvalidTokens(tokens: string[]) {
    if (!tokens || tokens.length === 0) return;

    await this.prisma.deviceToken.deleteMany({
      where: { token: { in: tokens } },
    });

    this.logger.log(`Removed ${tokens.length} invalid device tokens`);
  }
}
