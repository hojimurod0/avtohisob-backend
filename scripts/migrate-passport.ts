import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

export async function migratePassportNotes(client: any = prisma) {
  console.log('>> [MIGRATION] Pasport izohlarini ko\u2018chirish boshlandi...');

  const salesWithPassportNote = await client.sale.findMany({
    where: {
      note: {
        contains: '[[PASPORT',
      },
    },
  });

  console.log(
    `>> [MIGRATION] Topilgan sotuvlar soni: ${salesWithPassportNote.length}`,
  );

  let updatedCount = 0;
  const passportRegex = /\[\[PASPORT\s*([A-Za-z0-9]+)\s*;\s*([0-9]+)\s*\]\]/;

  for (const sale of salesWithPassportNote) {
    const match = sale.note.match(passportRegex);
    if (!match) continue;

    const passportNumber = match[1].replace(/\s+/g, '').toUpperCase();
    const passportPinfl = match[2].trim();

    // Clean note from [[PASPORT ...]] but preserve other text
    const cleanedNote = sale.note
      .replace(passportRegex, '')
      .replace(/^\s*\n|\n\s*$/g, '')
      .trim();

    await client.sale.update({
      where: { id: sale.id },
      data: {
        passportNumber,
        passportPinfl,
        note: cleanedNote,
      },
    });

    updatedCount++;

    console.log(
      `>> [MIGRATION] Sotuv #${sale.id}: ${passportNumber} / ${passportPinfl} ko\u2018chirildi`,
    );
  }

  console.log(
    `>> [MIGRATION] Muvaffaqiyatli yakunlandi. Ko\u2018chirilgan yozuvlar: ${updatedCount}`,
  );

  return { found: salesWithPassportNote.length, migrated: updatedCount };
}

// Direct execution
if (process.argv[1]?.includes('migrate-passport')) {
  migratePassportNotes()
    .catch((err) => {
      console.error('>> [MIGRATION ERROR]:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
