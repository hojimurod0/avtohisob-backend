-- Obuna muddati presetlari: faqat yangi NULLABLE ustunlar — eski qatorlar o'zgarmaydi.
ALTER TABLE "dealerships" ADD COLUMN "subscription_kind" VARCHAR(10),
    ADD COLUMN "subscription_days" SMALLINT,
    ADD COLUMN "subscription_until" VARCHAR(10);
