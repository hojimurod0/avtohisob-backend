import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('--- Migrating legacy notes to structured fields ---');

  const sales = await prisma.sale.findMany({
    where: {
      note: {
        contains: '[[',
      },
    },
    include: {
      schedules: true,
    },
  });

  console.log(Found  sales with custom note tags.);

  let updatedCount = 0;
  let scheduleCount = 0;

  for (const sale of sales) {
    let note = sale.note || '';
    let isLegacy = sale.isLegacy;
    let shouldUpdate = false;

    if (note.includes('[[AVVALGI]]')) {
      isLegacy = true;
      note = note.replace(/\[\[AVVALGI\]\]/g, '').trim();
      shouldUpdate = true;
    }

    const scheduleMatch = note.match(/\[\[JADVAL\s+([^\]]+)\]\]/);
    const customSchedules: { number: number; dueDate: Date; amount: bigint }[] = [];

    if (scheduleMatch && scheduleMatch[1]) {
      const scheduleStr = scheduleMatch[1];
      const items = scheduleStr.split(';').map((s) => s.trim()).filter(Boolean);

      items.forEach((item, index) => {
        const [dueDateStr, amountStr] = item.split(':').map((s) => s.trim());
        if (dueDateStr && amountStr) {
          const amount = BigInt(Math.round(Number(amountStr)));
          customSchedules.push({
            number: index + 1,
            dueDate: new Date(dueDateStr),
            amount,
          });
        }
      });

      note = note.replace(scheduleMatch[0], '').trim();
      shouldUpdate = true;
    }

    if (shouldUpdate) {
      await prisma.(async (tx) => {
        await tx.sale.update({
          where: { id: sale.id },
          data: {
            isLegacy,
            note,
          },
        });

        if (customSchedules.length > 0 && sale.schedules.length === 0) {
          for (const s of customSchedules) {
            await tx.saleSchedule.create({
              data: {
                saleId: sale.id,
                number: s.number,
                dueDate: s.dueDate,
                amount: s.amount,
              },
            });
            scheduleCount++;
          }
        }
      });

      updatedCount++;
    }
  }

  console.log(Successfully migrated  sales, created  schedule rows.);
}

main()
  .catch((e) => {
    console.error('Error during migration:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.();
  });
