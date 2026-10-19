import { initializeApp, cert } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import fs from 'fs';
import path from 'path';

const serviceAccount = JSON.parse(
  fs.readFileSync(path.resolve('./avto-diler-firebase.json'), 'utf8')
);

const app = initializeApp({
  credential: cert(serviceAccount),
});

const testToken =
  'cst6CMAcQ4G7Xne3RYr44x:APA91bH4-h-0rc42PVBGfNhT4hcm9A6lVXstf-dQIZ8sD0foD5aV2Z7Lb8Nsrm5ODFNOSX-He4082O4Ky1SXo93-dXsKquOlItakq6NkBifRKvDNACVst3s';

const message = {
  token: testToken,
  notification: {
    title: 'Avto Diller Sinov',
    body: 'Firebase Cloud Messaging ulanishi muvaffaqiyatli ishga tushdi!',
  },
  data: {
    type: 'general',
    screen: 'notifications',
    notification_id: 'test-' + Date.now(),
  },
  android: {
    priority: 'high',
    notification: {
      channelId: 'server_push',
      sound: 'default',
    },
  },
};

console.log('Push yuborilmoqda...');
try {
  const messaging = getMessaging(app);
  const response = await messaging.send(message);
  console.log('Muvaffaqiyatli yuborildi! Message ID:', response);
} catch (error) {
  console.error('Xatolik yuz berdi:', error);
}
