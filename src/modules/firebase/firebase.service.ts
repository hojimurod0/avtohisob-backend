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

      // Method 1: Inline service account JSON string
      if (fb.serviceAccountJson) {
        const credentials = JSON.parse(fb.serviceAccountJson);
        this.firebaseApp = initializeApp({
          credential: cert(credentials),
        });
        this.logger.log('Firebase initialized via SERVICE_ACCOUNT_JSON');
        return;
      }

      // Method 2: Service account JSON file path
      if (fb.serviceAccountPath && fs.existsSync(fb.serviceAccountPath)) {
        this.firebaseApp = initializeApp({
          credential: cert(fb.serviceAccountPath),
        });
        this.logger.log('Firebase initialized via SERVICE_ACCOUNT_PATH');
        return;
      }

      // Method 3: Direct env parameters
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

  async sendPushNotification(
    fcmToken: string,
    title: string,
    body: string,
    data?: Record<string, string>,
  ): Promise<boolean> {
    if (!this.firebaseApp) {
      this.logger.log(
        `[MOCK FCM] Token: ${fcmToken.slice(0, 15)}... | Title: "${title}" | Body: "${body}"`,
      );
      return true;
    }

    try {
      const messaging = getMessaging(this.firebaseApp);
      await messaging.send({
        token: fcmToken,
        notification: { title, body },
        data: data || {},
      });
      return true;
    } catch (error: any) {
      this.logger.warn(`[FCM Error] Push xabarnoma yuborilmadi: ${error.message}`);
      return false;
    }
  }
}
