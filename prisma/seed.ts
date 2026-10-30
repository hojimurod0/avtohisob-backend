import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

// Bazadagi BARCHA ma'lumotni o'chiradi — production serverda tasodifan ishga tushmasin.
if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DESTRUCTIVE !== 'yes') {
  console.error('To‘xtatildi: NODE_ENV=production. Rostdan kerak bo‘lsa ALLOW_DESTRUCTIVE=yes bilan ishga tushiring.');
  process.exit(1);
}

async function main() {
  console.log('--- [SEED] Eski maʼlumotlar to‘liq tozalanmoqda... ---');
  await prisma.refreshToken.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.deviceToken.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.saleSchedule.deleteMany();
  await prisma.sale.deleteMany();
  await prisma.carExpense.deleteMany();
  await prisma.car.deleteMany();
  await prisma.dealership.deleteMany();
  console.log('--- [SEED] Baza muvaffaqiyatli tozalandi. ---');

  // 1. Diler hisobi (Login: +998914887070, Parol: 7070)
  const passwordHash = await bcrypt.hash('7070', 10);
  const dealership = await prisma.dealership.create({
    data: {
      name: 'Arabboy aka',
      phone: '+998914887070',
      passwordHash,
      role: 'OWNER',
      isActive: true,
      accountantPhone: '+998914887070',
      reminderEnabled: true,
      reminderTime: '09:00',
      receiptCounter: 4,
    },
  });

  console.log(`>> [SEED] Diler yaratildi: ${dealership.phone} (Parol: 7070)`);

  const now = new Date();

  const daysAgo = (n: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - n);
    return d;
  };

  const daysFromNow = (n: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + n);
    return d;
  };

  // ============================================================================
  // OMBORDA TURGAN MASHINALAR (2 ta) — status = 'STOCK'
  // ============================================================================

  // 1. Onix — 12 000 $
  const carOnix = await prisma.car.create({
    data: {
      dealershipId: dealership.id,
      model: 'Chevrolet Onix',
      year: 2023,
      plate: '01A777AA',
      plateNormalized: '01A777AA',
      price: BigInt(12000),
      status: 'STOCK',
      sellerName: 'Ravshan Karimov',
      sellerPhone: '+998901234567',
      createdAt: daysAgo(10),
    },
  });

  await prisma.carExpense.create({
    data: {
      dealershipId: dealership.id,
      carId: carOnix.id,
      title: 'Mashina sotib olingan narxi',
      amount: BigInt(11200),
      date: daysAgo(10),
    },
  });

  console.log('>> [SEED] 1. Onix (12 000 $) — Omborda yaratildi.');

  // 2. Cobalt — 10 000 $
  const carCobalt = await prisma.car.create({
    data: {
      dealershipId: dealership.id,
      model: 'Chevrolet Cobalt',
      year: 2022,
      plate: '01B888BB',
      plateNormalized: '01B888BB',
      price: BigInt(10000),
      status: 'STOCK',
      sellerName: 'Dilshod Mahmudov',
      sellerPhone: '+998939876543',
      createdAt: daysAgo(15),
    },
  });

  await prisma.carExpense.create({
    data: {
      dealershipId: dealership.id,
      carId: carCobalt.id,
      title: 'Mashina sotib olingan narxi',
      amount: BigInt(9400),
      date: daysAgo(15),
    },
  });

  console.log('>> [SEED] 2. Cobalt (10 000 $) — Omborda yaratildi.');

  // ============================================================================
  // SOTILGAN MASHINALAR (3 ta) — status = 'SOLD'
  // ============================================================================

  // 3. Gentra — 10 000 $ (Naqd sotilgan, to‘liq yopilgan: CLOSED)
  const carGentra = await prisma.car.create({
    data: {
      dealershipId: dealership.id,
      model: 'Chevrolet Gentra',
      year: 2021,
      plate: '01C999CC',
      plateNormalized: '01C999CC',
      price: BigInt(10000),
      status: 'SOLD',
      sellerName: 'Botir Aliyev',
      sellerPhone: '+998971112233',
      createdAt: daysAgo(13),
    },
  });

  await prisma.carExpense.create({
    data: {
      dealershipId: dealership.id,
      carId: carGentra.id,
      title: 'Mashina sotib olingan narxi',
      amount: BigInt(9200),
      date: daysAgo(13),
    },
  });

  const saleGentra = await prisma.sale.create({
    data: {
      dealershipId: dealership.id,
      carId: carGentra.id,
      buyerName: 'Javohir Toshmatov',
      buyerPhone: '+998901112233',
      type: 'CASH',
      saleDate: daysAgo(13),
      price: BigInt(10000),
      downPayment: BigInt(10000),
      actualDownPayment: BigInt(10000),
      status: 'CLOSED',
      currency: 'USD',
      note: 'Naqd to‘liq to‘langan shartnoma',
      createdAt: daysAgo(13),
    },
  });

  await prisma.payment.create({
    data: {
      dealershipId: dealership.id,
      saleId: saleGentra.id,
      amount: BigInt(10000),
      kind: 'CASH',
      method: 'CASH',
      receiptNumber: 'KVT-000001',
      date: daysAgo(13),
      note: 'To‘liq naqd to‘lov',
      currency: 'USD',
      createdAt: daysAgo(13),
    },
  });

  console.log('>> [SEED] 3. Gentra (10 000 $) — Naqd sotilgan (Yopilgan).');

  // 4. Nexia 3 — 7 000 $ (Nasiyaga sotilgan, QARZDORLAR bo‘limida — to‘lov kechikkan)
  const carNexia = await prisma.car.create({
    data: {
      dealershipId: dealership.id,
      model: 'Chevrolet Nexia 3',
      year: 2020,
      plate: '01D111DD',
      plateNormalized: '01D111DD',
      price: BigInt(7000),
      status: 'SOLD',
      sellerName: 'Akmal Zokirov',
      sellerPhone: '+998993332211',
      createdAt: daysAgo(60),
    },
  });

  await prisma.carExpense.create({
    data: {
      dealershipId: dealership.id,
      carId: carNexia.id,
      title: 'Mashina sotib olingan narxi',
      amount: BigInt(6300),
      date: daysAgo(60),
    },
  });

  const saleNexia = await prisma.sale.create({
    data: {
      dealershipId: dealership.id,
      carId: carNexia.id,
      buyerName: 'Otabek Rustamov',
      buyerPhone: '+998903334455',
      type: 'PLAN',
      saleDate: daysAgo(60),
      price: BigInt(7000),
      downPayment: BigInt(2000),
      actualDownPayment: BigInt(2000),
      financed: BigInt(5000),
      months: 10,
      monthlyPayment: BigInt(500),
      lastPayment: BigInt(500),
      firstDueDate: daysAgo(30),
      status: 'ACTIVE',
      currency: 'USD',
      promiseDate: daysFromNow(2),
      promiseNote: 'Oylik maosh chiqishi bilan to‘layman',
      createdAt: daysAgo(60),
    },
  });

  await prisma.payment.create({
    data: {
      dealershipId: dealership.id,
      saleId: saleNexia.id,
      amount: BigInt(2000),
      kind: 'DOWN',
      method: 'CASH',
      receiptNumber: 'KVT-000002',
      date: daysAgo(60),
      note: 'Boshlang‘ich to‘lov',
      currency: 'USD',
      createdAt: daysAgo(60),
    },
  });

  console.log(
    '>> [SEED] 4. Nexia 3 (7 000 $) — Nasiyaga sotilgan (Qarzdorlikda, 30 kun kechikkan).',
  );

  // 5. Damas — 6 000 $ (Nasiyaga sotilgan, o‘z vaqtida to‘lov qilinyapti)
  const carDamas = await prisma.car.create({
    data: {
      dealershipId: dealership.id,
      model: 'Chevrolet Damas',
      year: 2022,
      plate: '01E222EE',
      plateNormalized: '01E222EE',
      price: BigInt(6000),
      status: 'SOLD',
      sellerName: 'Sobir Norov',
      sellerPhone: '+998944445566',
      createdAt: daysAgo(45),
    },
  });

  await prisma.carExpense.create({
    data: {
      dealershipId: dealership.id,
      carId: carDamas.id,
      title: 'Mashina sotib olingan narxi',
      amount: BigInt(5400),
      date: daysAgo(45),
    },
  });

  const saleDamas = await prisma.sale.create({
    data: {
      dealershipId: dealership.id,
      carId: carDamas.id,
      buyerName: 'Sardor Qodirov',
      buyerPhone: '+998905556677',
      type: 'PLAN',
      saleDate: daysAgo(45),
      price: BigInt(6000),
      downPayment: BigInt(1000),
      actualDownPayment: BigInt(1000),
      financed: BigInt(5000),
      months: 10,
      monthlyPayment: BigInt(500),
      lastPayment: BigInt(500),
      firstDueDate: daysAgo(15),
      status: 'ACTIVE',
      currency: 'USD',
      note: 'O‘z vaqtida to‘lanayotgan faol shartnoma',
      createdAt: daysAgo(45),
    },
  });

  await prisma.payment.create({
    data: {
      dealershipId: dealership.id,
      saleId: saleDamas.id,
      amount: BigInt(1000),
      kind: 'DOWN',
      method: 'CASH',
      receiptNumber: 'KVT-000003',
      date: daysAgo(45),
      note: 'Boshlang‘ich to‘lov',
      currency: 'USD',
      createdAt: daysAgo(45),
    },
  });

  await prisma.payment.create({
    data: {
      dealershipId: dealership.id,
      saleId: saleDamas.id,
      amount: BigInt(500),
      kind: 'INSTALLMENT',
      method: 'CASH',
      receiptNumber: 'KVT-000004',
      date: daysAgo(15),
      note: '1-oy to‘lovi',
      currency: 'USD',
      createdAt: daysAgo(15),
    },
  });

  console.log(
    '>> [SEED] 5. Damas (6 000 $) — Nasiyaga sotilgan (To‘lov rejasi bo‘yicha to‘lanmoqda).',
  );

  console.log('\n=== [SEED] Muvaffaqiyatli yakunlandi! ===');
  console.log('Bitta diler: +998914887070 (Parol: 7070)');
  console.log('Jami mashinalar: 5 ta');
  console.log(' - Omborda: 2 ta (Onix 12 000 $, Cobalt 10 000 $)');
  console.log(
    ' - Sotilgan: 3 ta (Gentra naqd yopilgan, Nexia 3 qarzdorlikda, Damas to‘lanmoqda)',
  );
}

main()
  .catch((e) => {
    console.error('Seed xatosi:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
