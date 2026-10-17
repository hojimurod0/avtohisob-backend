import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { AppConfigService } from '../../config/app-config.service.js';

@Injectable()
export class DevSmsService {
  private readonly logger = new Logger(DevSmsService.name);

  constructor(private readonly configService: AppConfigService) {}

  async sendSms(phone: string, message: string): Promise<boolean> {
    const token = this.configService.sms.devsmsToken;

    if (!token) {
      this.logger.log(`[MOCK DEV-SMS] To: ${phone} | Message: "${message}"`);
      return true;
    }

    try {
      await axios.post(
        'https://devsms.uz/api/send',
        {
          phone,
          message,
          from: this.configService.sms.devsmsFrom,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      this.logger.log(`[DevSMS] Muvaffaqiyatli yuborildi: ${phone}`);
      return true;
    } catch (error: any) {
      this.logger.warn(
        `[DevSMS] Xatolik: ${error.response?.data?.message || error.message}. Mock console ga chiqarildi: ${phone} -> ${message}`,
      );
      return true;
    }
  }

  async sendUniversalOtp(phone: string, otpCode: string): Promise<boolean> {
    const message = `Avto Diller tasdiqlash kodi: ${otpCode}`;
    return this.sendSms(phone, message);
  }
}
