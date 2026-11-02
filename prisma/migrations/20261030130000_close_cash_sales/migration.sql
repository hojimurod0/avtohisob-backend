-- Naqd sotuv yaratilganda to'liq to'lanadi (boshlang'ich to'lovni bekor qilib bo'lmaydi), lekin avval "ACTIVE" bo'lib qolardi.
UPDATE "sales" SET "status" = 'CLOSED' WHERE "type" = 'CASH' AND "status" = 'ACTIVE';
