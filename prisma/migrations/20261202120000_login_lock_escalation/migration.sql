-- S-1: PIN taxminiga qarshi o'sib boruvchi blok (15 daq → 1 soat → 24 soat).
-- Ketma-ket bloklar soni; muvaffaqiyatli kirishda yoki oxirgi blokdan 24 soat o'tgach nolga tushadi.
ALTER TABLE "dealerships" ADD COLUMN "lock_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "staff" ADD COLUMN "lock_count" INTEGER NOT NULL DEFAULT 0;
