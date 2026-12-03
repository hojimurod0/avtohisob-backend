-- AvtoHisob: ko'p diler (tenant) boshqaruvi — blok, obuna muddati, oxirgi kirish.
-- Mavjud dilerlar ACTIVE va muddatsiz (paid_until NULL) bo'lib qoladi: hech kim bloklanib qolmaydi.
CREATE TYPE "DealershipStatus" AS ENUM ('ACTIVE', 'BLOCKED');

ALTER TABLE "dealerships"
    ADD COLUMN "status" "DealershipStatus" NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN "blocked_at" TIMESTAMP(3),
    ADD COLUMN "blocked_reason" VARCHAR(200),
    ADD COLUMN "paid_until" TIMESTAMP(3),
    ADD COLUMN "last_login_at" TIMESTAMP(3);
