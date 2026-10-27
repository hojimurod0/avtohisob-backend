-- AlterTable
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(128);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "payments_dealership_id_idempotency_key_idx" ON "payments"("dealership_id", "idempotency_key");
