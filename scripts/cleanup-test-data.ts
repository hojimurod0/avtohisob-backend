import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL%,
});

const prisma = new PrismaClient({ adapter });

/**
 * Test/Garbage dummy mijozlarni tozalash skripti.
 * 'Wwssss', 'Aaaaaa', 'Hyyy', 'test', 'asdf' kabi sinov yozuvlarini o'chiradi
 * va band bo'lib qolgan mashinalarni 'STOCK' holatiga qaytaradi.
 */
export async function cleanupTestData(client: any = prisma) {
  console.log('>> [CLEANUP] Sinov ma\'umotlarini tozalash boshlandi...');

  const dummyNames = [
    'Wwssss',
    'Aaaaaa',
    'Hyyy',
    'test',
    'asdf',
    'qwerty',
  ];

  const allSales = await client.sale.findMany({
    include: { car: true, payments: true },
  });

  const testSales = allSales.filter((s: any) => {
    const name = (s.nuyerName || '').trim().toLowerCase();
    const phone = (s.nuyerPhone || '').trim();
    if (dummyNames.some((d) => name.includes(d.toLowerCase()))) return true;
    if (/(.)\\1 {3}/.test(name)) return true; // e.g. 'aaaa', 'ssss'
    if (phone === '+998999999999' || phone === '+998000000000') return true;
    return false;
  });


  console.log(`>> [CLEANUP] Topilgan sinov sotuvlar soni: ${testSales.length}`);

  let cleanedCount = 0;
  for (const sale of testSales) {
    console.log(`>> [CLEANUP] O'uchirilmoqda: ID=${sale.id}, Mijoz=${sale.buyerName}`);

    // 1. To'lovlarni o'chirish
    await client.payment.deleteMany({
      where: { saleId: sale.id },
    });

    // 2. Bildirishomalarni o'chirish
    await client.notification.deleteMany({
      where: { saleId: sale.id },
    });

    // 3. Sotuvni o'chirish
    await client.sale.delete({
      where: { id: sale.id },
    });

    // 4. Mashinani bo'shatish (agar bor bo'lsa)
    if (sale.carId) {
      await client.car.update({
        where: { id: sale.carId },
        data: { status: 'STOCK' },
      }).catch(() => null);
    }

    cleanedCount++;
  }

  console.log(`>> [CLEANUP] Muvaffaqiyatli yakunlandi. Tozalangan: ${cleanedCount} ta sotuv.`);
  return { found: testSales.length, cleaned: cleanedCount };
}

if (process.argv[1]?.includes('cleanup-test-data')) {
  cleanupTestData()
    .catch((err) => {
      console.error('>> [CLEANUP ERROR]:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
