import { Injectable, Logger } from '@nestjs/common';
import { DevicePlatform } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { RegisterDeviceDto } from './dto/register-device.dto.js';

@Injectable()
export class DevicesService {
  private readonly logger = new Logger(DevicesService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** `staffId` — xodim qurilmasi (auth'dan), null — salon egasi (S-9). */
  async registerDevice(
    dealershipId: string,
    dto: RegisterDeviceDto,
    staffId: string | null = null,
  ) {
    const platform =
      dto.platform === 'ios' ? DevicePlatform.IOS : DevicePlatform.ANDROID;

    const device = await this.prisma.deviceToken.upsert({
      where: { token: dto.token },
      update: {
        dealershipId,
        staffId,
        platform,
        appVersion: dto.app_version || null,
        lastSeenAt: new Date(),
      },
      create: {
        dealershipId,
        staffId,
        token: dto.token,
        platform,
        appVersion: dto.app_version || null,
        lastSeenAt: new Date(),
      },
    });

    this.logger.log(
      `Device registered: dealership ${dealershipId}, platform: ${platform}`,
    );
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

  async getDealershipTokens(dealershipId: string): Promise<string[]> {
    const tokens = await this.prisma.deviceToken.findMany({
      where: { dealershipId },
      select: { token: true },
    });

    return tokens.map((t) => t.token);
  }

  /** Faqat salon egasining qurilmalari (S-9: xodim qurilmalari — `staff_id` bor — kirmaydi). */
  async getOwnerTokens(dealershipId: string): Promise<string[]> {
    const tokens = await this.prisma.deviceToken.findMany({
      where: { dealershipId, staffId: null },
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
