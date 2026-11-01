-- Sotuvchi ustunlari `db push` bilan NULL bo'ladigan qilib yaratilgan bazalarda ham sxemaga moslashtiriladi:
-- NULL → '', standart qiymat '' va NOT NULL. Toza bazada hech narsani o'zgartirmaydi.
UPDATE "cars" SET "seller_passport" = '' WHERE "seller_passport" IS NULL;
UPDATE "cars" SET "seller_pinfl" = '' WHERE "seller_pinfl" IS NULL;
UPDATE "cars" SET "seller_passport_photo" = '' WHERE "seller_passport_photo" IS NULL;
UPDATE "cars" SET "seller_passport_photo_back" = '' WHERE "seller_passport_photo_back" IS NULL;

ALTER TABLE "cars"
  ALTER COLUMN "seller_passport" SET DEFAULT '',
  ALTER COLUMN "seller_passport" SET NOT NULL,
  ALTER COLUMN "seller_pinfl" SET DEFAULT '',
  ALTER COLUMN "seller_pinfl" SET NOT NULL,
  ALTER COLUMN "seller_passport_photo" SET DEFAULT '',
  ALTER COLUMN "seller_passport_photo" SET NOT NULL,
  ALTER COLUMN "seller_passport_photo_back" SET DEFAULT '',
  ALTER COLUMN "seller_passport_photo_back" SET NOT NULL;
