// Mijoz uchun parolli Excel hisobotini yaratadi (Excel o'zi ochadi, hech qanday dastur o'rnatish shart emas).
//
//   DATABASE_URL=... REPORT_PASSWORD=... REPORT_DEALERSHIP_ID=<diler UUID> node scripts/backup/export-report.mjs <chiqish.xlsx> "<sana belgisi>"
//
// Hisobot faqat bitta dilerning (REPORT_DEALERSHIP_ID) ma'lumotidan tuziladi — bir serverda bir nechta
// avtosalon bo'lsa, boshqa salon ma'lumoti mijozga ketib qolmaydi.
// Parol buyruq qatorida emas, muhit o'zgaruvchisida beriladi. Fayl Office'ning o'z shifrlashi
// (AES-256, SHA-512, 100 000 iteratsiya) bilan yoziladi; shifrlanmagan nusxa diskka yozilmaydi.
// Ishlashi uchun backend `pnpm build` qilingan bo'lishi kerak (dist/ dagi hisob-kitob kodi ishlatiladi).
import { writeFileSync } from 'node:fs';
import officeCrypto from 'officecrypto-tool';
import { loadReportData } from './report/load-report-data.mjs';
import { buildReportWorkbook } from './report/build-workbook.mjs';

const MIN_PASSWORD_LENGTH = 12;

const [outFile, backupLabel = ''] = process.argv.slice(2);
const { DATABASE_URL, REPORT_PASSWORD, REPORT_DEALERSHIP_ID } = process.env;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (!outFile || !DATABASE_URL || !REPORT_PASSWORD) {
  console.error('Foydalanish: DATABASE_URL va REPORT_PASSWORD kerak: node export-report.mjs <chiqish.xlsx> "<sana>"');
  process.exit(2);
}
if (!REPORT_DEALERSHIP_ID || !UUID_RE.test(REPORT_DEALERSHIP_ID.trim())) {
  console.error("REPORT_DEALERSHIP_ID (hisobot qaysi dilerniki — UUID, `npm run dealers -- list`) berilmagan yoki noto'g'ri.");
  process.exit(2);
}
if (REPORT_PASSWORD.length < MIN_PASSWORD_LENGTH) {
  console.error(`REPORT_PASSWORD kamida ${MIN_PASSWORD_LENGTH} belgi bo'lishi kerak (parol qanchalik uzun bo'lsa, shunchalik xavfsiz).`);
  process.exit(2);
}

const data = await loadReportData(DATABASE_URL, REPORT_DEALERSHIP_ID.trim());
const workbook = Buffer.from(await buildReportWorkbook(data, backupLabel));
writeFileSync(outFile, officeCrypto.encrypt(workbook, { password: REPORT_PASSWORD }), { mode: 0o600 });
console.log(`Hisobot yozildi: ${outFile} (${data.sales.length} sotuv, ${data.payments.length} to'lov, ${data.cars.length} mashina)`);
