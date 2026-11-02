-- Sotuv paytidagi mashina egasi (sotuvchi) nusxasi. Ustunlar avval `db push` bilan qo'shilgan bo'lsa ham xavfsiz.
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "prev_owner_name" VARCHAR(80);
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "prev_owner_phone" VARCHAR(13);
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "prev_owner_passport" VARCHAR(16);
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "prev_owner_pinfl" VARCHAR(14);

-- Mavjud shartnomalar: bo'sh qolgan nusxa mashinaning hozirgi sotuvchi ma'lumotidan to'ldiriladi.
UPDATE "sales" s SET
  "prev_owner_name"     = COALESCE(NULLIF(s."prev_owner_name", ''), c."seller_name", ''),
  "prev_owner_phone"    = COALESCE(NULLIF(s."prev_owner_phone", ''), c."seller_phone", ''),
  "prev_owner_passport" = COALESCE(NULLIF(s."prev_owner_passport", ''), c."seller_passport", ''),
  "prev_owner_pinfl"    = COALESCE(NULLIF(s."prev_owner_pinfl", ''), c."seller_pinfl", '')
FROM "cars" c
WHERE c."id" = s."car_id";

UPDATE "sales" SET "prev_owner_name" = '' WHERE "prev_owner_name" IS NULL;
UPDATE "sales" SET "prev_owner_phone" = '' WHERE "prev_owner_phone" IS NULL;
UPDATE "sales" SET "prev_owner_passport" = '' WHERE "prev_owner_passport" IS NULL;
UPDATE "sales" SET "prev_owner_pinfl" = '' WHERE "prev_owner_pinfl" IS NULL;

ALTER TABLE "sales"
  ALTER COLUMN "prev_owner_name" TYPE VARCHAR(80),
  ALTER COLUMN "prev_owner_name" SET DEFAULT '',
  ALTER COLUMN "prev_owner_name" SET NOT NULL,
  ALTER COLUMN "prev_owner_phone" TYPE VARCHAR(13),
  ALTER COLUMN "prev_owner_phone" SET DEFAULT '',
  ALTER COLUMN "prev_owner_phone" SET NOT NULL,
  ALTER COLUMN "prev_owner_passport" TYPE VARCHAR(16),
  ALTER COLUMN "prev_owner_passport" SET DEFAULT '',
  ALTER COLUMN "prev_owner_passport" SET NOT NULL,
  ALTER COLUMN "prev_owner_pinfl" TYPE VARCHAR(14),
  ALTER COLUMN "prev_owner_pinfl" SET DEFAULT '',
  ALTER COLUMN "prev_owner_pinfl" SET NOT NULL;
