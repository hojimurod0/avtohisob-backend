-- AvtoHisob v3 (5-sessiya): faqat yangi NULLABLE ustunlar — eski ma'lumot o'zgarmaydi, hech narsa o'chmaydi.

-- S-6: mashinani kim omborga qo'shgan (ism snapshot; FK yo'q — xodim bloklansa/o'zgarsa tarix qoladi).
ALTER TABLE "cars" ADD COLUMN "created_by_user_id" VARCHAR(36),
    ADD COLUMN "created_by_name" VARCHAR(120);

-- S-9: qurilma xodimga tegishlimi (null — salon egasi).
ALTER TABLE "device_tokens" ADD COLUMN "staff_id" TEXT;
CREATE INDEX "device_tokens_staff_id_idx" ON "device_tokens"("staff_id");
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_staff_id_fkey"
    FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A-1: admin kiritgan oxirgi obuna (oylar, narx $, qachon).
ALTER TABLE "dealerships" ADD COLUMN "subscription_months" SMALLINT,
    ADD COLUMN "subscription_price" INTEGER,
    ADD COLUMN "subscription_at" TIMESTAMP(3);
