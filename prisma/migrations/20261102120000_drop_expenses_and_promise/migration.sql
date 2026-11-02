-- Mashina xarajatlari va to'lov va'dasi funksiyalari olib tashlandi.
-- DIQQAT: bu jadval va ustunlardagi ma'lumotlar butunlay o'chiriladi (deploydan oldin zaxira nusxa oling).
DROP TABLE IF EXISTS "car_expenses";
ALTER TABLE "sales" DROP COLUMN IF EXISTS "promise_date";
ALTER TABLE "sales" DROP COLUMN IF EXISTS "promise_note";
