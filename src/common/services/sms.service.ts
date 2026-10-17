import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import axios from 'axios';
import { DevSmsService } from './dev-sms.service.js';
import { AppConfigService } from '../../config/app-config.service.js';

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private eskizToken: string | null = null;

  constructor(
    private readonly devSmsService: DevSmsService,
    private readonly configService: AppConfigService,
  ) {}

  private async getEskizToken(): Promise<string> {
    if (this.eskizToken) return this.eskizToken;

    try {
      const response = await axios.post(
        'https://notify.eskiz.uz/api/auth/login',
        {
          email: this.configService.sms.eskizEmail,
          password: this.configService.sms.eskizPassword,
        },
      );

      this.eskizToken = response.data.data.token;
      return String(this.eskizToken);
    } catch (error: any) {
      this.logger.error(
        'Eskiz login xatosi:',
        error.response?.data ?? error.message,
      );

      throw new InternalServerErrorException(
        'SMS provayderga ulanishda xatolik yuz berdi',
      );
    }
  }

  async sendSms(
    phone: string,
    message: string,
    retryCount = 0,
    otpCode?: string,
  ): Promise<boolean> {
    const isDev = this.configService.server.isDev;

    // Local development mode check
    if (isDev && !this.configService.sms.eskizEmail) {
      return this.devSmsService.sendSms(phone, message);
    }

    try {
      const token = await this.getEskizToken();
      await axios.post(
        'https://notify.eskiz.uz/api/message/sms/send',
        {
          mobile_phone: phone.replace(/\D/g, ''),
          message,
          from: this.configService.sms.eskizFrom,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      this.logger.log(`[Eskiz SMS] Muvaffaqiyatli yuborildi: ${phone}`);
      return true;
    } catch (error: any) {
      if (error.response?.status === 401 && retryCount < 1) {
        this.eskizToken = null;
        return this.sendSms(phone, message, retryCount + 1, otpCode);
      }

      this.logger.error(
        `[Eskiz SMS Xatolik] ${phone} raqamiga yuborilmadi:`,
        error.response?.data ?? error.message,
      );

      // Fallback to DevSms or mock
      this.logger.warn(
        `[SMS Fallback] Eskiz xatosi tufayli DevSMS zaxira provayderiga yoʻnaltirilmoqda...`,
      );

      try {
        if (otpCode) {
          await this.devSmsService.sendUniversalOtp(phone, otpCode);
        } else {
          await this.devSmsService.sendSms(phone, message);
        }
        return true;
      } catch {
        if (isDev) {
          this.logger.warn(
            `[SMS Service Mock] Lokal muhitda SMS konsolga chiqarildi: ${phone} -> ${message}`,
          );
          return true;
        }

        throw new InternalServerErrorException(
          'SMS yuborishda xatolik yuz berdi',
        );
      }
    }
  }

  async sendOtp(
    phone: string,
    otpCode: string,
    customMessage?: string,
  ): Promise<boolean> {
    const message =
      customMessage || `Avto Diller tasdiqlash kodi: ${otpCode}`;

    return this.sendSms(phone, message, 0, otpCode);
  }
}
