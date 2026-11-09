-- AvtoHisob: umumiy xarajatlar (ijara, oylik, reklama...) — oylik foyda hisobi uchun.
CREATE TABLE "overheads" (
    "id" TEXT NOT NULL,
    "dealership_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "note" VARCHAR(200) NOT NULL DEFAULT '',
    "amount" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "overheads_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "overheads_dealership_id_date_idx" ON "overheads"("dealership_id", "date");

ALTER TABLE "overheads" ADD CONSTRAINT "overheads_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
