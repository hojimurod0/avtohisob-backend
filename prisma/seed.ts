import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

// Deterministic UUIDs for demo data
const DEMO_DEALERSHIP_ID = '11111111-1111-4111-8111-111111111111';
const CAR1_ID = '22222222-0001-4000-8000-000000000001';
const CAR2_ID = '22222222-0002-4000-8000-000000000002';
const CAR3_ID = '22222222-0003-4000-8000-000000000003';
const CAR4_ID = '22222222-0004-4000-8000-000000000004';
const CAR5_ID = '22222222-0005-4000-8000-000000000005';
const SALE1_ID = '33333333-0001-4000-8000-000000000001';
const SALE2_ID = '33333333-0002-4000-8000-000000000002';
const PAYMENT1_ID = '44444444-0001-4000-8000-000000000001';
const PAYMENT2_ID = '44444444-0002-4000-8000-000000000002';

async function main() {
  console.log(
    '>> [SEED] AvtoDiler boshlangʻich demo maʼlumotlarini tozalash va yuklash...',
  );

  // Clean in reverse dependency order
  await prisma.auditLog.deleteMany({});
  await prisma.notification.deleteMany({});
  await prisma.deviceToken.deleteMany({});
  await prisma.payment.deleteMany({});
  await prisma.sale.deleteMany({});
  await prisma.carExpense.deleteMany({});
  await prisma.car.deleteMany({});
  await prisma.refreshToken.deleteMany({});
  await prisma.dealership.deleteMany({});

  // 1. Dealership (Diler hisobi - auth dealership orqali ishlaydi)
  const passwordHash = await bcrypt.hash('7777', 10);
  const dealership = await prisma.dealership.create({
    data: {
      id: DEMO_DEALERSHIP_ID,
      name: 'Avto Lux',
      phone: '+998940090356',
      passwordHash,
      role: 'OWNER',
      isActive: true,
      accountantPhone: '+998901234567',
      accountantTelegramChatId: '',
      reminderEnabled: true,
      reminderTime: '09:00',
      receiptCounter: 2,
    },
  });

  console.log(
    `>> [SEED] Diler yaratildi: ${dealership.phone} (PIN: 7777, id: ${dealership.id})`,
  );

  // 2. Cars
  // Car 1: Sold (Kia K5)
  const car1 = await prisma.car.create({
    data: {
      id: CAR1_ID,
      dealershipId: dealership.id,
      model: 'Kia K5 GT-Line',
      year: 2023,
      plate: '01 K 505 KK',
      plateNormalized: '01K505KK',
      status: 'SOLD',
      price: BigInt(310000000),
    },
  });

  // Car 2: Sold (Cobalt - overdue demo)
  const car2 = await prisma.car.create({
    data: {
      id: CAR2_ID,
      dealershipId: dealership.id,
      model: 'Chevrolet Cobalt',
      year: 2024,
      plate: '01 A 123 AA',
      plateNormalized: '01A123AA',
      status: 'SOLD',
      price: BigInt(150000000),
    },
  });

  // Car 3: In Stock (BYD Song Plus)
  await prisma.car.create({
    data: {
      id: CAR3_ID,
      dealershipId: dealership.id,
      model: 'BYD Song Plus DM-i',
      year: 2024,
      plate: '01 B 777 BB',
      plateNormalized: '01B777BB',
      status: 'STOCK',
      price: BigInt(340000000),
    },
  });

  // Car 4: In Stock (Gentra)
  await prisma.car.create({
    data: {
      id: CAR4_ID,
      dealershipId: dealership.id,
      model: 'Chevrolet Gentra',
      year: 2022,
      plate: '10 X 999 XX',
      plateNormalized: '10X999XX',
      status: 'STOCK',
      price: BigInt(140000000),
    },
  });

  // Car 5: In Stock (Elantra)
  await prisma.car.create({
    data: {
      id: CAR5_ID,
      dealershipId: dealership.id,
      model: 'Hyundai Elantra',
      year: 2023,
      plate: '01 H 303 HH',
      plateNormalized: '01H303HH',
      status: 'STOCK',
      price: BigInt(260000000),
    },
  });

  // 3. Sales
  // Sale 1: Kia K5 (Ali Valiyev)
  const today = new Date();
  const nextMonth = new Date(today);
  nextMonth.setMonth(nextMonth.getMonth() + 1);

  await prisma.sale.create({
    data: {
      id: SALE1_ID,
      dealershipId: dealership.id,
      carId: car1.id,
      buyerName: 'Ali Valiyev',
      buyerPhone: '+998901234567',
      type: 'PLAN',
      saleDate: today,
      price: BigInt(310000000),
      downPayment: BigInt(0),
      months: 2,
      firstDueDate: nextMonth,
      monthlyPayment: BigInt(155000000),
      lastPayment: BigInt(155000000),
      financed: BigInt(310000000),
      status: 'ACTIVE',
    },
  });

  // Sale 2: Cobalt (Abror Toshmatov - Overdue demo)
  const twoMonthsAgo = new Date(today);
  twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);

  const oneMonthAgo = new Date(today);
  oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);

  const sale2 = await prisma.sale.create({
    data: {
      id: SALE2_ID,
      dealershipId: dealership.id,
      carId: car2.id,
      buyerName: 'Abror Toshmatov',
      buyerPhone: '+998935554411',
      type: 'PLAN',
      saleDate: twoMonthsAgo,
      price: BigInt(150000000),
      downPayment: BigInt(30000000),
      actualDownPayment: BigInt(30000000),
      months: 12,
      firstDueDate: oneMonthAgo,
      monthlyPayment: BigInt(10000000),
      lastPayment: BigInt(10000000),
      financed: BigInt(120000000),
      status: 'ACTIVE',
    },
  });

  // Payments for Sale 2:
  // 1. Down payment (30M)
  await prisma.payment.create({
    data: {
      id: PAYMENT1_ID,
      dealershipId: dealership.id,
      saleId: sale2.id,
      date: twoMonthsAgo,
      amount: BigInt(30000000),
      kind: 'DOWN',
      method: 'CASH',
      receiptNumber: 'KVT-000001',
    },
  });

  // 2. Partial installment (2.5M of 10M -> 7.5M overdue)
  await prisma.payment.create({
    data: {
      id: PAYMENT2_ID,
      dealershipId: dealership.id,
      saleId: sale2.id,
      date: oneMonthAgo,
      amount: BigInt(2500000),
      kind: 'INSTALLMENT',
      method: 'CARD',
      receiptNumber: 'KVT-000002',
    },
  });

  console.log('>> [SEED] AvtoDiler demo maʼlumotlari muvaffaqiyatli yuklandi!');
}

main()
  .catch((e) => {
    console.error('>> [SEED Error]:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
