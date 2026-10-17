import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('>> [SEED] Avto Diller boshlangʻich maʼlumotlarini yuklash boshlandi...');

  // 1. Create Default Admin User
  const adminPhone = '+998900000001';
  const existingAdmin = await prisma.user.findUnique({
    where: { phone: adminPhone },
  });

  if (!existingAdmin) {
    const hashedPassword = await bcrypt.hash('Admin2026!', 10);
    await prisma.user.create({
      data: {
        phone: adminPhone,
        password: hashedPassword,
        fullName: 'Bosh Administrator',
        role: 'ADMIN',
      },
    });
    console.log(`>> [SEED] Admin foydalanuvchi yaratildi: ${adminPhone} / Admin2026!`);
  }

  // 2. Create Initial Car Brands & Models
  const brandsData = [
    {
      name: 'Chevrolet',
      slug: 'chevrolet',
      models: [
        { name: 'Cobalt', slug: 'cobalt', bodyType: 'SEDAN' },
        { name: 'Gentra', slug: 'gentra', bodyType: 'SEDAN' },
        { name: 'Onix', slug: 'onix', bodyType: 'SEDAN' },
        { name: 'Tracker', slug: 'tracker', bodyType: 'CROSSOVER' },
        { name: 'Malibu 2', slug: 'malibu-2', bodyType: 'SEDAN' },
        { name: 'Tahoe', slug: 'tahoe', bodyType: 'SUV' },
        { name: 'Traverse', slug: 'traverse', bodyType: 'SUV' },
        { name: 'Damas', slug: 'damas', bodyType: 'MINIVAN' },
        { name: 'Labo', slug: 'labo', bodyType: 'PICKUP' },
      ],
    },
    {
      name: 'BYD',
      slug: 'byd',
      models: [
        { name: 'Song Plus DM-i', slug: 'song-plus-dmi', bodyType: 'CROSSOVER' },
        { name: 'Chazor', slug: 'chazor', bodyType: 'SEDAN' },
        { name: 'Han', slug: 'han', bodyType: 'SEDAN' },
        { name: 'Tang', slug: 'tang', bodyType: 'SUV' },
        { name: 'Seagull', slug: 'seagull', bodyType: 'HATCHBACK' },
        { name: 'Seal', slug: 'seal', bodyType: 'SEDAN' },
      ],
    },
    {
      name: 'Kia',
      slug: 'kia',
      models: [
        { name: 'K5', slug: 'k5', bodyType: 'SEDAN' },
        { name: 'Sportage', slug: 'sportage', bodyType: 'CROSSOVER' },
        { name: 'Sorento', slug: 'sorento', bodyType: 'SUV' },
        { name: 'Sonet', slug: 'sonet', bodyType: 'CROSSOVER' },
        { name: 'Carnival', slug: 'carnival', bodyType: 'MINIVAN' },
      ],
    },
    {
      name: 'Hyundai',
      slug: 'hyundai',
      models: [
        { name: 'Elantra', slug: 'elantra', bodyType: 'SEDAN' },
        { name: 'Sonata', slug: 'sonata', bodyType: 'SEDAN' },
        { name: 'Tucson', slug: 'tucson', bodyType: 'CROSSOVER' },
        { name: 'Santa Fe', slug: 'santa-fe', bodyType: 'SUV' },
      ],
    },
    {
      name: 'Toyota',
      slug: 'toyota',
      models: [
        { name: 'Camry', slug: 'camry', bodyType: 'SEDAN' },
        { name: 'Corolla', slug: 'corolla', bodyType: 'SEDAN' },
        { name: 'RAV4', slug: 'rav4', bodyType: 'CROSSOVER' },
        { name: 'Land Cruiser 300', slug: 'land-cruiser-300', bodyType: 'SUV' },
        { name: 'Prado', slug: 'prado', bodyType: 'SUV' },
      ],
    },
  ];

  for (const b of brandsData) {
    const brand = await prisma.carBrand.upsert({
      where: { slug: b.slug },
      update: {},
      create: {
        name: b.name,
        slug: b.slug,
      },
    });

    for (const m of b.models) {
      await prisma.carModel.upsert({
        where: {
          brandId_slug: {
            brandId: brand.id,
            slug: m.slug,
          },
        },
        update: {},
        create: {
          brandId: brand.id,
          name: m.name,
          slug: m.slug,
          bodyType: m.bodyType as any,
        },
      });
    }
  }

  console.log('>> [SEED] Markalar va modellar muvaffaqiyatli yuklandi!');
}

main()
  .catch((e) => {
    console.error('>> [SEED Error]:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
