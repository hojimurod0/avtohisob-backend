import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

// Deterministic UUID for demo dealership
const DEMO_DEALERSHIP_ID = '11111111-1111-4111-8111-111111111111';

function calculatePlan(price: number, down: number, months: number) {
  const financed = price - down;
  const monthly = Math.floor(financed / months);
  const lastMonthly = financed - monthly * (months - 1);
  return { financed, monthly, lastMonthly };
}

async function main() {
  console.log('>> [SEED] AvtoDiler yangi to\u2018liq mock ma\u2018lumotlarini tozalash va yuklash...');

  // 1. Clean existing records in reverse dependency order
  await prisma.auditLog.deleteMany({});
  await prisma.notification.deleteMany({});
  await prisma.deviceToken.deleteMany({});
  await prisma.payment.deleteMany({});
  await prisma.sale.deleteMany({});
  await prisma.carExpense.deleteMany({});
  await prisma.car.deleteMany({});
  await prisma.refreshToken.deleteMany({});
  await prisma.dealership.deleteMany({});

  // 2. Dealership (Diler hisobi: +998940090356, PIN: 7777)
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
      receiptCounter: 0,
    },
  });

  console.log(`>> [SEED] Diler hisobi yaratildi: ${dealership.phone} (PIN: 7777)`);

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

  let receiptCounter = 0;

  // Helper to create sold cars on plan (installments)
  async function createSoldPlanCar(params: {
    model: string;
    year: number;
    plate: string;
    carCost: number;
    buyerName: string;
    buyerPhone: string;
    saleDaysAgo: number;
    firstDueDaysAgo: number;
    price: number;
    downPayment: number;
    months: number;
    installmentsPaid?: { daysAgo: number; amount: number }[];
    promiseDaysFromNow?: number | null;
    promiseNote?: string;
  }) {
    const saleDate = daysAgo(params.saleDaysAgo);
    const firstDueDate = daysAgo(params.firstDueDaysAgo);
    const plan = calculatePlan(params.price, params.downPayment, params.months);

    const car = await prisma.car.create({
      data: {
        dealershipId: dealership.id,
        model: params.model,
        year: params.year,
        plate: params.plate,
        plateNormalized: params.plate.replace(/\s+/g, '').toUpperCase(),
        status: 'SOLD',
        price: BigInt(params.price),
        createdAt: saleDate,
      },
    });

    if (params.carCost > 0) {
      await prisma.carExpense.create({
        data: {
          dealershipId: dealership.id,
          carId: car.id,
          date: saleDate,
          title: 'Mashina olingan narxi',
          amount: BigInt(params.carCost),
        },
      });
    }

    const sale = await prisma.sale.create({
      data: {
        dealershipId: dealership.id,
        carId: car.id,
        buyerName: params.buyerName,
        buyerPhone: params.buyerPhone,
        type: 'PLAN',
        saleDate,
        price: BigInt(params.price),
        downPayment: BigInt(params.downPayment),
        actualDownPayment: BigInt(params.downPayment),
        months: params.months,
        firstDueDate,
        monthlyPayment: BigInt(plan.monthly),
        lastPayment: BigInt(plan.lastMonthly),
        financed: BigInt(plan.financed),
        status: 'ACTIVE',
        promiseDate: params.promiseDaysFromNow !== null && params.promiseDaysFromNow !== undefined ? daysFromNow(params.promiseDaysFromNow) : null,
        promiseNote: params.promiseNote || '',
        createdAt: saleDate,
      },
    });

    // Down payment
    if (params.downPayment > 0) {
      receiptCounter++;
      await prisma.payment.create({
        data: {
          dealershipId: dealership.id,
          saleId: sale.id,
          date: saleDate,
          amount: BigInt(params.downPayment),
          kind: 'DOWN',
          method: 'CASH',
          receiptNumber: `KVT-${String(receiptCounter).padStart(6, '0')}`,
          createdAt: saleDate,
        },
      });
    }

    // Installment payments
    if (params.installmentsPaid) {
      for (const inst of params.installmentsPaid) {
        receiptCounter++;
        const pDate = daysAgo(inst.daysAgo);
        await prisma.payment.create({
          data: {
            dealershipId: dealership.id,
            saleId: sale.id,
            date: pDate,
            amount: BigInt(inst.amount),
            kind: 'INSTALLMENT',
            method: 'CASH',
            receiptNumber: `KVT-${String(receiptCounter).padStart(6, '0')}`,
            createdAt: pDate,
          },
        });
      }
    }

    return { car, sale };
  }

  // ==============================================================================
  // 3. 12 TA QARZDOR (OVERDUE) NASIYA SAVDOLARI (MOCK DATA)
  // ==============================================================================

  // 1. Abror Toshmatov - Cobalt (35 kun kechikkan, qisman to'lagan)
  await createSoldPlanCar({
    model: 'Chevrolet Cobalt',
    year: 2024,
    plate: '01 A 123 AA',
    carCost: 110_000_000,
    buyerName: 'Abror Toshmatov',
    buyerPhone: '+998935554411',
    saleDaysAgo: 65,
    firstDueDaysAgo: 35,
    price: 150_000_000,
    downPayment: 30_000_000,
    months: 12,
    installmentsPaid: [{ daysAgo: 35, amount: 2_500_000 }],
    promiseDaysFromNow: 4,
    promiseNote: "Hafta oxirigacha to'liq yopaman dedi",
  });

  // 2. Sardor Karimov - Gentra (30 kun kechikkan, 2 oylik qarzdor)
  await createSoldPlanCar({
    model: 'Chevrolet Gentra',
    year: 2023,
    plate: '01 D 456 CC',
    carCost: 125_000_000,
    buyerName: 'Sardor Karimov',
    buyerPhone: '+998901234567',
    saleDaysAgo: 90,
    firstDueDaysAgo: 60,
    price: 165_000_000,
    downPayment: 35_000_000,
    months: 10,
    installmentsPaid: [{ daysAgo: 60, amount: 13_000_000 }],
    promiseDaysFromNow: 2,
    promiseNote: "Mijoz xorijdan pul o'tkazmasini kutmoqda",
  });

  // 3. Bobur Mirzayev - Tracker 2 (20 kun kechikkan, to'lov umuman qilmagan)
  await createSoldPlanCar({
    model: 'Chevrolet Tracker 2',
    year: 2023,
    plate: '10 Y 789 YY',
    carCost: 175_000_000,
    buyerName: 'Bobur Mirzayev',
    buyerPhone: '+998942223344',
    saleDaysAgo: 50,
    firstDueDaysAgo: 20,
    price: 220_000_000,
    downPayment: 50_000_000,
    months: 12,
    installmentsPaid: [],
    promiseDaysFromNow: null,
    promiseNote: "Telefon ko'tarmayapti, SMS eslatma yuborildi",
  });

  // 4. Jamshid Ismoilov - Onix Premier (15 kun kechikkan)
  await createSoldPlanCar({
    model: 'Chevrolet Onix Premier',
    year: 2024,
    plate: '01 M 111 MM',
    carCost: 145_000_000,
    buyerName: 'Jamshid Ismoilov',
    buyerPhone: '+998971112233',
    saleDaysAgo: 75,
    firstDueDaysAgo: 45,
    price: 190_000_000,
    downPayment: 40_000_000,
    months: 15,
    installmentsPaid: [{ daysAgo: 45, amount: 10_000_000 }],
    promiseDaysFromNow: 5,
    promiseNote: "Oylik maoshini kutmoqda, 25-sanagacha beradi",
  });

  // 5. Otabek Yusupov - Kia K5 (50 kun kechikkan, 2 oylik qarz)
  await createSoldPlanCar({
    model: 'Kia K5 GT-Line',
    year: 2023,
    plate: '01 K 505 KK',
    carCost: 260_000_000,
    buyerName: 'Otabek Yusupov',
    buyerPhone: '+998907776655',
    saleDaysAgo: 110,
    firstDueDaysAgo: 80,
    price: 320_000_000,
    downPayment: 80_000_000,
    months: 12,
    installmentsPaid: [{ daysAgo: 80, amount: 20_000_000 }],
    promiseDaysFromNow: 3,
    promiseNote: "Biznes sherigi pul o'tkazishi bilan to'laydi",
  });

  // 6. Nodirbek Qodirov - Monza 1.3T (25 kun kechikkan, qisman to'lagan)
  await createSoldPlanCar({
    model: 'Chevrolet Monza 1.3T',
    year: 2024,
    plate: '01 Z 909 ZZ',
    carCost: 140_000_000,
    buyerName: 'Nodirbek Qodirov',
    buyerPhone: '+998993334455',
    saleDaysAgo: 55,
    firstDueDaysAgo: 25,
    price: 185_000_000,
    downPayment: 35_000_000,
    months: 10,
    installmentsPaid: [{ daysAgo: 25, amount: 5_000_000 }],
    promiseDaysFromNow: 2,
    promiseNote: "Dushanba kuni qolgan 10 mln ni beradi",
  });

  // 7. Sherzod Aliyev - BYD Chazor (12 kun kechikkan)
  await createSoldPlanCar({
    model: 'BYD Chazor',
    year: 2024,
    plate: '80 B 333 BB',
    carCost: 180_000_000,
    buyerName: 'Sherzod Aliyev',
    buyerPhone: '+998914445566',
    saleDaysAgo: 42,
    firstDueDaysAgo: 12,
    price: 230_000_000,
    downPayment: 50_000_000,
    months: 12,
    installmentsPaid: [],
    promiseDaysFromNow: 1,
    promiseNote: "Ertaga karta orqali o'tkazib beradi",
  });

  // 8. Ulug'bek Nazarov - Hyundai Elantra (20 kun kechikkan, qisman to'lagan)
  await createSoldPlanCar({
    model: 'Hyundai Elantra',
    year: 2023,
    plate: '01 H 303 HH',
    carCost: 200_000_000,
    buyerName: 'Ulug\u2018bek Nazarov',
    buyerPhone: '+998939990011',
    saleDaysAgo: 80,
    firstDueDaysAgo: 50,
    price: 260_000_000,
    downPayment: 60_000_000,
    months: 10,
    installmentsPaid: [
      { daysAgo: 50, amount: 20_000_000 },
      { daysAgo: 20, amount: 8_000_000 },
    ],
    promiseDaysFromNow: 6,
    promiseNote: "Safardan qaytgach to'laydi",
  });

  // 9. Farrux Murodov - Damas Van (40 kun kechikkan)
  await createSoldPlanCar({
    model: 'Chevrolet Damas Van',
    year: 2024,
    plate: '10 D 007 DD',
    carCost: 75_000_000,
    buyerName: 'Farrux Murodov',
    buyerPhone: '+998905556677',
    saleDaysAgo: 100,
    firstDueDaysAgo: 70,
    price: 95_000_000,
    downPayment: 20_000_000,
    months: 12,
    installmentsPaid: [{ daysAgo: 70, amount: 6_250_000 }],
    promiseDaysFromNow: null,
    promiseNote: "Yuk tashish mavsumi sustligi sababli kechikmoqda",
  });

  // 10. Jasur Olimov - Spark (22 kun kechikkan)
  await createSoldPlanCar({
    model: 'Chevrolet Spark',
    year: 2021,
    plate: '01 G 654 FF',
    carCost: 65_000_000,
    buyerName: 'Jasur Olimov',
    buyerPhone: '+998973332211',
    saleDaysAgo: 52,
    firstDueDaysAgo: 22,
    price: 85_000_000,
    downPayment: 15_000_000,
    months: 7,
    installmentsPaid: [],
    promiseDaysFromNow: 3,
    promiseNote: "Plastik kartasiga pul tushishi bilan to'laydi",
  });

  // 11. Rustam Xolmatov - Malibu 2 Premier (35 kun kechikkan)
  await createSoldPlanCar({
    model: 'Chevrolet Malibu 2 Premier',
    year: 2022,
    plate: '01 R 700 RR',
    carCost: 220_000_000,
    buyerName: 'Rustam Xolmatov',
    buyerPhone: '+998908889900',
    saleDaysAgo: 95,
    firstDueDaysAgo: 65,
    price: 280_000_000,
    downPayment: 70_000_000,
    months: 12,
    installmentsPaid: [{ daysAgo: 65, amount: 17_500_000 }],
    promiseDaysFromNow: 4,
    promiseNote: "Uylanish to'yi tufayli to'lov kechikmoqda",
  });

  // 12. Anvar Saidov - Cobalt GS (16 kun kechikkan)
  await createSoldPlanCar({
    model: 'Chevrolet Cobalt GS',
    year: 2023,
    plate: '01 S 555 SS',
    carCost: 112_000_000,
    buyerName: 'Anvar Saidov',
    buyerPhone: '+998934441122',
    saleDaysAgo: 46,
    firstDueDaysAgo: 16,
    price: 145_000_000,
    downPayment: 25_000_000,
    months: 12,
    installmentsPaid: [],
    promiseDaysFromNow: 2,
    promiseNote: "Bankdan kredit kutmoqda, to'laydi",
  });

  // ==============================================================================
  // 4. VAQTIDA TO'LANAYOTGAN VA YOPILGAN SAVDOLAR
  // ==============================================================================

  // Shahzod Ergashev - Tracker 2 (Vaqtida, hali to'lov muddati kelmagan)
  await createSoldPlanCar({
    model: 'Chevrolet Tracker 2 Redline',
    year: 2024,
    plate: '01 T 888 TT',
    carCost: 185_000_000,
    buyerName: 'Shahzod Ergashev',
    buyerPhone: '+998901122334',
    saleDaysAgo: 15,
    firstDueDaysAgo: -15, // Kelasi oyda to'lov kuni
    price: 230_000_000,
    downPayment: 50_000_000,
    months: 12,
    installmentsPaid: [],
  });

  // Dilshod Rahimov - Naqd sotuv (Malibu 2)
  const malibuCar = await prisma.car.create({
    data: {
      dealershipId: dealership.id,
      model: 'Chevrolet Malibu 2',
      year: 2020,
      plate: '40 E 888 DD',
      plateNormalized: '40E888DD',
      status: 'SOLD',
      price: BigInt(215_000_000),
      createdAt: daysAgo(10),
    },
  });
  await prisma.carExpense.create({
    data: {
      dealershipId: dealership.id,
      carId: malibuCar.id,
      date: daysAgo(10),
      title: 'Mashina olingan narxi',
      amount: BigInt(185_000_000),
    },
  });
  const malibuSale = await prisma.sale.create({
    data: {
      dealershipId: dealership.id,
      carId: malibuCar.id,
      buyerName: 'Dilshod Rahimov',
      buyerPhone: '+998977778899',
      type: 'CASH',
      saleDate: daysAgo(10),
      price: BigInt(215_000_000),
      downPayment: BigInt(215_000_000),
      actualDownPayment: BigInt(215_000_000),
      months: 0,
      monthlyPayment: BigInt(0),
      lastPayment: BigInt(0),
      financed: BigInt(0),
      status: 'CLOSED',
      createdAt: daysAgo(10),
    },
  });
  receiptCounter++;
  await prisma.payment.create({
    data: {
      dealershipId: dealership.id,
      saleId: malibuSale.id,
      date: daysAgo(10),
      amount: BigInt(215_000_000),
      kind: 'CASH',
      method: 'CASH',
      receiptNumber: `KVT-${String(receiptCounter).padStart(6, '0')}`,
      createdAt: daysAgo(10),
    },
  });

  // Bekzod Toirov - To'liq yopilgan nasiya (Nexia 3)
  const nexiaCar = await prisma.car.create({
    data: {
      dealershipId: dealership.id,
      model: 'Chevrolet Nexia 3',
      year: 2019,
      plate: '01 N 333 NN',
      plateNormalized: '01N333NN',
      status: 'SOLD',
      price: BigInt(90_000_000),
      createdAt: daysAgo(120),
    },
  });
  const nexiaSale = await prisma.sale.create({
    data: {
      dealershipId: dealership.id,
      carId: nexiaCar.id,
      buyerName: 'Bekzod Toirov',
      buyerPhone: '+998909998877',
      type: 'PLAN',
      saleDate: daysAgo(120),
      price: BigInt(90_000_000),
      downPayment: BigInt(0),
      actualDownPayment: BigInt(0),
      months: 3,
      firstDueDate: daysAgo(90),
      monthlyPayment: BigInt(30_000_000),
      lastPayment: BigInt(30_000_000),
      financed: BigInt(90_000_000),
      status: 'CLOSED',
      createdAt: daysAgo(120),
    },
  });
  receiptCounter++;
  await prisma.payment.create({
    data: {
      dealershipId: dealership.id,
      saleId: nexiaSale.id,
      date: daysAgo(30),
      amount: BigInt(90_000_000),
      kind: 'INSTALLMENT',
      method: 'CASH',
      receiptNumber: `KVT-${String(receiptCounter).padStart(6, '0')}`,
      createdAt: daysAgo(30),
    },
  });

  // ==============================================================================
  // 5. OMBORDAGI MASHINALAR (STOCK)
  // ==============================================================================

  const stockCars = [
    { model: 'Chevrolet Tahoe Premier', year: 2024, plate: '01 W 777 WW', price: 850_000_000, cost: 780_000_000 },
    { model: 'BYD Song Plus DM-i Flagship', year: 2024, plate: 'RAQAMSIZ', price: 340_000_000, cost: 295_000_000 },
    { model: 'Chevrolet Traverse', year: 2023, plate: 'RAQAMSIZ', price: 520_000_000, cost: 460_000_000 },
    { model: 'Chevrolet Tracker 2', year: 2024, plate: 'RAQAMSIZ', price: 215_000_000, cost: 180_000_000 },
    { model: 'Chevrolet Cobalt Style', year: 2024, plate: '10 B 100 BB', price: 148_000_000, cost: 115_000_000 },
    { model: 'Kia Sportage X-Line', year: 2023, plate: '01 P 999 PP', price: 380_000_000, cost: 320_000_000 },
  ];

  for (const sc of stockCars) {
    const c = await prisma.car.create({
      data: {
        dealershipId: dealership.id,
        model: sc.model,
        year: sc.year,
        plate: sc.plate,
        plateNormalized: sc.plate.replace(/\s+/g, '').toUpperCase(),
        status: 'STOCK',
        price: BigInt(sc.price),
        createdAt: daysAgo(5),
      },
    });

    await prisma.carExpense.create({
      data: {
        dealershipId: dealership.id,
        carId: c.id,
        date: daysAgo(5),
        title: 'Mashina olingan narxi',
        amount: BigInt(sc.cost),
      },
    });
  }

  // Update dealership receipt counter
  await prisma.dealership.update({
    where: { id: dealership.id },
    data: { receiptCounter },
  });

  console.log(`>> [SEED] Barcha mock ma'lumotlar muvaffaqiyatli yuklandi!`);
  console.log(`>> [SEED] - Jami qarzdorlar (Nasiya to'lovi kechikkan): 12 ta`);
  console.log(`>> [SEED] - Ombordagi mashinalar (Stock): ${stockCars.length} ta`);
  console.log(`>> [SEED] - Kvitansiyalar hisoblagichi (KVT): ${receiptCounter} ta`);
}

main()
  .catch((e) => {
    console.error('>> [SEED Error]:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
