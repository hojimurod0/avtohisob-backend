-- v1.6.0: avvalgi mashinalar (is_legacy, sale_schedules), mashina sotuvchisi (seller_*), qisqa nasiya chegarasi.
-- Bu o'zgarishlar ilgari `prisma db push` bilan qo'llangan bo'lishi mumkin, shuning uchun hammasi IF NOT EXISTS:
-- toza bazada ham, allaqachon yangilangan production bazada ham xatosiz o'tadi.

-- AlterTable
ALTER TABLE "cars" ADD COLUMN IF NOT EXISTS "seller_name" VARCHAR(80) NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS "seller_phone" VARCHAR(13) NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "dealerships" ADD COLUMN IF NOT EXISTS "short_plan_months" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "payments" ALTER COLUMN "currency" SET DEFAULT 'USD';

-- AlterTable
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "is_legacy" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "currency" SET DEFAULT 'USD';

-- CreateTable
CREATE TABLE IF NOT EXISTS "sale_schedules" (
    "id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "number" SMALLINT NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,

    CONSTRAINT "sale_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "sale_schedules_sale_id_idx" ON "sale_schedules"("sale_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "sale_schedules_sale_id_number_key" ON "sale_schedules"("sale_id", "number");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_schedules_sale_id_fkey') THEN
    ALTER TABLE "sale_schedules" ADD CONSTRAINT "sale_schedules_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
