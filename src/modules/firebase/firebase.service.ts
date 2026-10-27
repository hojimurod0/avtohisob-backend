import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { initializeApp, cert, getApps, getApp, App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import * as fs from 'fs';
import { AppConfigService } from '../../config/app-config.service.js';

@Injectable()
export class FirebaseService implements OnModuleInit {
  private readonly logger = new Logger(FirebaseService.name);
  private firebaseApp: App | null = null;

  constructor(private readonly configService: AppConfigService) {}

  onModuleInit() {
    this.initFirebase();
  }

  private initFirebase() {
    try {
      const existingApps = getApps();
      if (existingApps.length > 0) {
        this.firebaseApp = getApp();
        return;
      }

      const fb = this.configService.firebase;

      if (fb.serviceAccountJson) {
        const credentials = JSON.parse(fb.serviceAccountJson);
        this.firebaseApp = initializeApp({
          credential: cert(credentials),
        });

        this.logger.log('Firebase initialized via SERVICE_ACCOUNT_JSON');
        return;
      }

      if (fb.serviceAccountPath && fs.existsSync(fb.serviceAccountPath)) {
        this.firebaseApp = initializeApp({
          credential: cert(fb.serviceAccountPath),
        });

        this.logger.log('Firebase initialized via SERVICE_ACCOUNT_PATH');
        return;
      }

      if (fb.projectId && fb.clientEmail && fb.privateKey) {
        this.firebaseApp = initializeApp({
          credential: cert({
            projectId: fb.projectId,
            clientEmail: fb.clientEmail,
            privateKey: fb.privateKey,
          }),
        });

        this.logger.log('Firebase initialized via individual credentials');
        return;
      }

      this.logger.warn(
        'Firebase sozlamalari topilmadi. Mock bildirishnoma rejimi faollashtirildi.',
      );
    } catch (error: any) {
      this.logger.error('Firebase initsializatsiya xatosi:', error.message);
    }
  }

  isInitialized(): boolean {
    return this.firebaseApp !== null;
  }

  async sendToDevice(
    token: string,
    title: string,
    body: string,
    data?: Record<string, string>,
    options?: {
      androidTag?: string;
      collapseKey?: string;
      channelId?: string;
    },
  ): Promise<{
    success: boolean;
    messageId?: string;
    error?: string;
    invalidToken?: boolean;
  }> {
    if (!token) {
      return { success: false, error: 'Token is empty' };
    }

    if (!this.firebaseApp) {
      this.logger.log(`[MOCK FCM SINGLE] "${token}": "${title}" - "${body}"`);
      return { success: true, messageId: `mock-msg-${Date.now()}` };
    }

    try {
      const messaging = getMessaging(this.firebaseApp);
      const stringData: Record<string, string> = {};

      if (data) {
        for (const [k, v] of Object.entries(data)) {
          stringData[k] = String(v ?? '');
        }
      }

      const messageId = await messaging.send({
        token,
        notification: { title, body },
        data: stringData,
        android: {
          priority: 'high',
          ...(options?.collapseKey ? { collapseKey: options.collapseKey } : {}),
          notification: {
            channelId: options?.channelId || 'reminders',
            sound: 'default',
            ...(options?.androidTag ? { tag: options.androidTag } : {}),
          },
        },
      });

      this.logger.log(
        `[FCM Send Success] messageId: ${messageId} to token: ${token.substring(0, 15)}...`,
      );

      return { success: true, messageId };
    } catch (error: any) {
      const code = error.code;
      const isInvalid =
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token' ||
        code === 'messaging/invalid-argument';

      this.logger.warn(`[FCM Send Error] ${error.code || error.message}`);
      return {
        success: false,
        error: error.message,
        invalidToken: isInvalid,
      };
    }
  }

  async sendMulticast(
    tokens: string[],
    title: string,
    body: string,
    data?: Record<string, string>,
    options?: {
      androidTag?: string;
      collapseKey?: string;
      channelId?: string;
    },
  ): Promise<string[]> {
    if (!tokens || tokens.length === 0) return [];

    if (!this.firebaseApp) {
      this.logger.log(
        `[MOCK FCM MULTICAST] ${tokens.length} ta qurilmaga: "${title}" - "${body}" (tag: ${options?.androidTag || 'none'}, collapse: ${options?.collapseKey || 'none'})`,
      );

      return [];
    }

    try {
      const messaging = getMessaging(this.firebaseApp);
      const stringData: Record<string, string> = {};

      if (data) {
        for (const [k, v] of Object.entries(data)) {
          stringData[k] = String(v ?? '');
        }
      }

      const response = await messaging.sendEachForMulticast({
        tokens,
        notification: { title, body },
        data: stringData,
        android: {
          priority: 'high',
          ...(options?.collapseKey ? { collapseKey: options.collapseKey } : {}),
          notification: {
            channelId: options?.channelId || 'reminders',
            sound: 'default',
            ...(options?.androidTag ? { tag: options.androidTag } : {}),
          },
        },
      });

      const invalidTokens: string[] = [];
      response.responses.forEach((resp, idx) => {
        if (!resp.success && resp.error) {
          const code = resp.error.code;
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token' ||
            code === 'messaging/invalid-argument'
          ) {
            invalidTokens.push(tokens[idx]);
          }
        }
      });

      return invalidTokens;
    } catch (error: any) {
      this.logger.warn(`[FCM Multicast Error]: ${error.message}`);
      return [];
    }
  }
}
