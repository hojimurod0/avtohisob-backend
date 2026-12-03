import { Injectable, NotFoundException } from '@nestjs/common';
import type { Dealership, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { normalizePhone } from '../../common/helpers/format.helper.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  private formatSettings(dealership: Dealership) {
    return {
      dealership_name: dealership.name,
      accountant_phone: dealership.accountantPhone || '',
      accountant_telegram_chat_id: dealership.accountantTelegramChatId || '',
      reminder_enabled: dealership.reminderEnabled,
      reminder_time: dealership.reminderTime,
    };
  }

  async getSettings(dealershipId: string) {
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
    });

    if (!dealership) {
      throw new NotFoundException({
        code: 'DEALERSHIP_NOT_FOUND',
        message: 'Dilerlik topilmadi',
      });
    }

    return this.formatSettings(dealership);
  }

  async updateSettings(dealershipId: string, dto: UpdateSettingsDto) {
    const data: Prisma.DealershipUpdateInput = {};

    if (dto.dealership_name !== undefined) data.name = dto.dealership_name;

    if (dto.accountant_phone !== undefined)
      data.accountantPhone = dto.accountant_phone
        ? normalizePhone(dto.accountant_phone)
        : '';

    if (dto.accountant_telegram_chat_id !== undefined)
      data.accountantTelegramChatId = dto.accountant_telegram_chat_id;

    if (dto.reminder_enabled !== undefined)
      data.reminderEnabled = dto.reminder_enabled;

    if (dto.reminder_time !== undefined) data.reminderTime = dto.reminder_time;

    const updated = await this.prisma.dealership.update({
      where: { id: dealershipId },
      data,
    });

    return this.formatSettings(updated);
  }
}
