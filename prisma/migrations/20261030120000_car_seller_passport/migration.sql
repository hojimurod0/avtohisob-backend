-- Mashina sotuvchisining pasport ma'lumotlari va rasmlari.
-- IF NOT EXISTS: ustunlar qo'lda (db push) qo'shilgan serverda ham xavfsiz ishlaydi.
ALTER TABLE "cars" ADD COLUMN IF NOT EXISTS "seller_passport" VARCHAR(16) NOT NULL DEFAULT '';
ALTER TABLE "cars" ADD COLUMN IF NOT EXISTS "seller_pinfl" VARCHAR(14) NOT NULL DEFAULT '';
ALTER TABLE "cars" ADD COLUMN IF NOT EXISTS "seller_passport_photo" TEXT NOT NULL DEFAULT '';
ALTER TABLE "cars" ADD COLUMN IF NOT EXISTS "seller_passport_photo_back" TEXT NOT NULL DEFAULT '';
