-- Mashina rangi va probegi (km): faqat yangi ustunlar — eski ma'lumot o'zgarmaydi, hech narsa o'chmaydi.
-- Eski mashinalarda color = '' (default), mileage = NULL.
ALTER TABLE "cars" ADD COLUMN "color" VARCHAR(30) NOT NULL DEFAULT '',
    ADD COLUMN "mileage" INTEGER;
