-- AvtoHisob: avtosalon egasining ismi (admin panelda ko'rsatiladi). Mavjud dilerlarda NULL qoladi.
ALTER TABLE "dealerships" ADD COLUMN "owner_name" VARCHAR(120);
