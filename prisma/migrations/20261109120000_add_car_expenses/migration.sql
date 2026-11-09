-- AvtoHisob: mashina xarajatlari (olingan narx, ta'mir, hujjat...) — tannarx va foyda hisobi uchun.
CREATE TABLE "car_expenses" (
    "id" TEXT NOT NULL,
    "dealership_id" TEXT NOT NULL,
    "car_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "amount" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "car_expenses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "car_expenses_car_id_idx" ON "car_expenses"("car_id");
CREATE INDEX "car_expenses_dealership_id_idx" ON "car_expenses"("dealership_id");

ALTER TABLE "car_expenses" ADD CONSTRAINT "car_expenses_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "car_expenses" ADD CONSTRAINT "car_expenses_car_id_fkey" FOREIGN KEY ("car_id") REFERENCES "cars"("id") ON DELETE CASCADE ON UPDATE CASCADE;
