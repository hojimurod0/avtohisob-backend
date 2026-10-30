import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

// Bazadagi BARCHA ma'lumotni o'chiradi — production serverda tasodifan ishga tushmasin.
if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DESTRUCTIVE !== 'yes') {
  console.error('To‘xtatildi: NODE_ENV=production. Rostdan kerak bo‘lsa ALLOW_DESTRUCTIVE=yes bilan ishga tushiring.');
  process.exit(1);
}

async function clean() {
  console.log('>> [CLEAN] Serverdagi barcha maʼlumotlar tozalanmoqda...');

  // 1. Bog'liq jadvallarni ketma-ketlikda o'chirish (Foreign Key xavfsizligi)
  const delRefresh = await prisma.refreshToken.deleteMany();
  const delNotif = await prisma.notification.deleteMany();
  const delDevices = await prisma.deviceToken.deleteMany();
  const delAudit = await prisma.auditLog.deleteMany();
  const delPayments = await prisma.payment.deleteMany();
  const delSchedules = await prisma.saleSchedule.deleteMany();
  const delSales = await prisma.sale.deleteMany();
  const delExpenses = await prisma.carExpense.deleteMany();
  const delCars = await prisma.car.deleteMany();
  const delDealers = await prisma.dealership.deleteMany();

  console.log('>> [CLEAN] Oʻchirilgan maʼlumotlar soni:');
  console.log(`   - Refresh Tokenlar: ${delRefresh.count}`);
  console.log(`   - Bildirishnomalar: ${delNotif.count}`);
  console.log(`   - Qurilma tokenlari: ${delDevices.count}`);
  console.log(`   - Audit loglar: ${delAudit.count}`);
  console.log(`   - Toʻlovlar: ${delPayments.count}`);
  console.log(`   - Nasiya jadvallari: ${delSchedules.count}`);
  console.log(`   - Sotuvlar: ${delSales.count}`);
  console.log(`   - Mashina xarajatlari: ${delExpenses.count}`);
  console.log(`   - Mashinalar: ${delCars.count}`);
  console.log(`   - Dilerliklar: ${delDealers.count}`);
  console.log('>> [CLEAN] Maʼlumotlar bazasi 100% muvaffaqiyatli tozalandi! (Toza MVP rejim)');
}

clean()
  .catch((e) => {
    console.error('>> [CLEAN Error]:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
