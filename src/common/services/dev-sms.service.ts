import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import axios from 'axios';
import { AppConfigService } from '../../config/app-config.service.js';

export interface DevSmsSendResponse {
  success: boolean;
  message?: string;
  data?: {
    sms_id?: number;
    device_sms_id?: number;
    request_id?: string;
    status?: string;
    parts_count?: number;
    total_cost?: number;
    balance?: number;
    type?: string;
    [key: string]: any;
  };
  error?: string;
}

export interface DevSmsBalanceResponse {
  success: boolean;
  data?: {
    balance: number;
    sms_price: number;
    statistics?: {
      total_sms: number;
      total_spent: number;
      today_sms: number;
      today_spent: number;
      month_sms: number;
      month_spent: number;
    };
  };
  error?: string;
}

@Injectable()
export class DevSmsService {
  private readonly logger = new Logger(DevSmsService.name);
  private readonly baseUrl = 'https://devsms.uz/api';

  constructor(private readonly configService: AppConfigService) {}

  private getToken(): string | null {
    return this.configService.sms.devsmsToken;
  }

  private cleanPhone(phone: string): string {
    return phone.replace(/\D/g, '');
  }

  /**
   * 1. Oddiy SMS yuborish (Standard SMS)
   * POST https://devsms.uz/api/send_sms.php
   */
  async sendSms(
    phone: string,
    message: string,
    options?: { from?: string; callbackUrl?: string },
  ): Promise<DevSmsSendResponse> {
    const isDev = this.configService.isDev;
    const token = this.getToken();
    const cleanPhone = this.cleanPhone(phone);
    const from = options?.from || this.configService.sms.devsmsFrom;

    if (!token) {
      this.logger.warn(
        `[DevSMS] DEVSMS_TOKEN sozlanmagan (Telefon: ${cleanPhone})`,
      );

      if (isDev) {
        return {
          success: true,
          message: 'Dev mode: SMS yuborish simulyatsiya qilindi',
          data: { status: 'simulated', parts_count: 1 },
        };
      }

      throw new InternalServerErrorException('DevSMS token sozlanmagan');
    }

    try {
      const payload: Record<string, any> = {
        phone: cleanPhone,
        message,
        from,
      };

      if (options?.callbackUrl) {
        payload.callback_url = options.callbackUrl;
      }

      const response = await axios.post<DevSmsSendResponse>(
        `${this.baseUrl}/send_sms.php`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          timeout: 10000,
        },
      );

      this.logger.log(`[DevSMS] SMS muvaffaqiyatli yuborildi: ${cleanPhone}`);
      return response.data;
    } catch (error: any) {
      const errorData = error.response?.data;

      this.logger.error(
        `[DevSMS Xatolik] ${cleanPhone} raqamiga SMS ketmadi:`,
        errorData ?? error.message,
      );

      if (isDev) {
        this.logger.warn(`[DevSMS] Xatolik yuz berdi (Telefon: ${cleanPhone})`);

        return {
          success: true,
          message: 'Dev mode: simulyatsiya bilan davom etildi',
          data: { status: 'simulated_after_error' },
        };
      }

      throw new InternalServerErrorException(
        errorData?.error || 'DevSMS orqali xabar yuborishda xatolik yuz berdi',
      );
    }
  }

  /**
   * 1.1 Universal OTP SMS yuborish (Tasdiqlangan shablonlar bilan)
   * POST https://devsms.uz/api/send_sms.php
   * template_type:
   * 1 = Amaliyot tasdiqlash
   * 2 = Parol tiklash
   * 3 = Ro'yxatdan o'tish
   * 4 = Tizimga kirish
   */
  async sendUniversalOtp(
    phone: string,
    otpCode: string,
    options?: {
      templateType?: 1 | 2 | 3 | 4;
      serviceName?: string;
      callbackUrl?: string;
    },
  ): Promise<DevSmsSendResponse> {
    const isDev = this.configService.isDev;
    const token = this.getToken();
    const cleanPhone = this.cleanPhone(phone);
    const serviceName =
      options?.serviceName || this.configService.sms.devsmsServiceName;
    const templateType = options?.templateType || 4; // default: 4 (Tizimga kirish)

    if (!token) {
      this.logger.warn(
        `[DevSMS OTP] DEVSMS_TOKEN sozlanmagan (Telefon: ${cleanPhone}, Servis: ${serviceName})`,
      );

      if (isDev) {
        return {
          success: true,
          message: 'Dev mode: Universal OTP simulyatsiya qilindi',
          data: { status: 'simulated', type: 'universal_otp' },
        };
      }

      throw new InternalServerErrorException('DevSMS token sozlanmagan');
    }

    try {
      const payload: Record<string, any> = {
        phone: cleanPhone,
        type: 'universal_otp',
        template_type: templateType,
        service_name: serviceName,
        otp_code: otpCode,
      };

      if (options?.callbackUrl) {
        payload.callback_url = options.callbackUrl;
      }

      const response = await axios.post<DevSmsSendResponse>(
        `${this.baseUrl}/send_sms.php`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          timeout: 10000,
        },
      );

      this.logger.log(
        `[DevSMS OTP] Universal OTP muvaffaqiyatli yuborildi: ${cleanPhone}`,
      );

      return response.data;
    } catch (error: any) {
      const errorData = error.response?.data;

      this.logger.error(
        `[DevSMS OTP Xatolik] ${cleanPhone} raqamiga OTP ketmadi:`,
        errorData ?? error.message,
      );

      if (isDev) {
        this.logger.warn(
          `[DevSMS OTP] Xatolik yuz berdi (Telefon: ${cleanPhone})`,
        );

        return {
          success: true,
          message: 'Dev mode: simulyatsiya bilan davom etildi',
          data: { status: 'simulated_after_error' },
        };
      }

      throw new InternalServerErrorException(
        errorData?.error || 'DevSMS Universal OTP yuborishda xatolik yuz berdi',
      );
    }
  }

  /**
   * 1.2 Mobil qurilmadan SMS yuborish (DevSMS Sender ilovasi orqali)
   */
  async sendDeviceSms(
    phone: string,
    message: string,
    options?: {
      deviceId?: number;
      expiresIn?: number;
      callbackUrl?: string;
      clientRef?: string;
    },
  ): Promise<DevSmsSendResponse> {
    const token = this.getToken();
    const cleanPhone = this.cleanPhone(phone);

    if (!token) {
      throw new InternalServerErrorException('DevSMS token sozlanmagan');
    }

    try {
      const payload: Record<string, any> = {
        phone: cleanPhone,
        type: 'device',
        message,
      };

      if (options?.deviceId) payload.device_id = options.deviceId;
      if (options?.expiresIn) payload.expires_in = options.expiresIn;
      if (options?.callbackUrl) payload.callback_url = options.callbackUrl;
      if (options?.clientRef) payload.client_ref = options.clientRef;

      const response = await axios.post<DevSmsSendResponse>(
        `${this.baseUrl}/send_sms.php`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          timeout: 10000,
        },
      );

      return response.data;
    } catch (error: any) {
      this.logger.error(
        `[DevSMS Device] SMS yuborishda xatolik:`,
        error.response?.data ?? error.message,
      );

      throw new InternalServerErrorException(
        error.response?.data?.error || 'DevSMS device SMS yuborishda xatolik',
      );
    }
  }

  /**
   * 2. DevSMS hisob balansini olish
   * GET https://devsms.uz/api/get_balance.php
   */
  async getBalance(): Promise<DevSmsBalanceResponse> {
    const token = this.getToken();
    if (!token) {
      return {
        success: false,
        error: 'DEVSMS_TOKEN sozlanmagan',
      };
    }

    try {
      const response = await axios.get<DevSmsBalanceResponse>(
        `${this.baseUrl}/get_balance.php`,
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 5000,
        },
      );

      return response.data;
    } catch (error: any) {
      this.logger.error(
        `[DevSMS Balance] Balansni olishda xatolik:`,
        error.response?.data ?? error.message,
      );

      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  /**
   * 3. SMS statusini tekshirish
   * GET https://devsms.uz/api/get_status.php
   */
  async getStatus(query: {
    smsId?: number;
    requestId?: string;
    deviceSmsId?: number;
  }): Promise<any> {
    const token = this.getToken();
    if (!token) {
      throw new InternalServerErrorException('DEVSMS_TOKEN sozlanmagan');
    }

    const params: Record<string, any> = {};
    if (query.smsId) params.sms_id = query.smsId;
    if (query.requestId) params.request_id = query.requestId;
    if (query.deviceSmsId) params.device_sms_id = query.deviceSmsId;

    try {
      const response = await axios.get(`${this.baseUrl}/get_status.php`, {
        headers: { Authorization: `Bearer ${token}` },
        params,
        timeout: 5000,
      });

      return response.data;
    } catch (error: any) {
      this.logger.error(
        `[DevSMS Status] Statusni olishda xatolik:`,
        error.response?.data ?? error.message,
      );

      throw new InternalServerErrorException(
        error.response?.data?.error || 'SMS statusini olishda xatolik',
      );
    }
  }

  /**
   * 4. SMS tarixini olish
   * GET https://devsms.uz/api/get_history.php
   */
  async getHistory(query?: {
    limit?: number;
    offset?: number;
    status?: string;
  }): Promise<any> {
    const token = this.getToken();
    if (!token) {
      throw new InternalServerErrorException('DEVSMS_TOKEN sozlanmagan');
    }

    try {
      const response = await axios.get(`${this.baseUrl}/get_history.php`, {
        headers: { Authorization: `Bearer ${token}` },
        params: query,
        timeout: 5000,
      });
      return response.data;
    } catch (error: any) {
      this.logger.error(
        `[DevSMS History] Tarixni olishda xatolik:`,
        error.response?.data ?? error.message,
      );

      throw new InternalServerErrorException(
        error.response?.data?.error || 'SMS tarixini olishda xatolik',
      );
    }
  }
}
