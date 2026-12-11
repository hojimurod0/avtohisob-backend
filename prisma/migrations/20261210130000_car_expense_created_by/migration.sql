-- O-4: mashina xarajatini kim qo'shgani (eski qatorlarda NULL).
ALTER TABLE "car_expenses" ADD COLUMN "created_by_user_id" VARCHAR(36);
ALTER TABLE "car_expenses" ADD COLUMN "created_by_name" VARCHAR(120);
