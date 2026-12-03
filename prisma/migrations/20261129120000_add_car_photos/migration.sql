-- AvtoHisob: mashina rasmlari (fayllar diskda, bazada tartibi va egasi).
CREATE TABLE "car_photos" (
    "id" TEXT NOT NULL,
    "dealership_id" TEXT NOT NULL,
    "car_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "car_photos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "car_photos_car_id_idx" ON "car_photos"("car_id");

CREATE INDEX "car_photos_dealership_id_idx" ON "car_photos"("dealership_id");

ALTER TABLE "car_photos" ADD CONSTRAINT "car_photos_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "car_photos" ADD CONSTRAINT "car_photos_car_id_fkey" FOREIGN KEY ("car_id") REFERENCES "cars"("id") ON DELETE CASCADE ON UPDATE CASCADE;
