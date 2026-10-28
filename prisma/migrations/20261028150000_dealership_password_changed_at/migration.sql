-- Parol almashganda eski sessiyalarni bekor qilish uchun.
ALTER TABLE "dealerships" ADD COLUMN IF NOT EXISTS "password_changed_at" TIMESTAMP(3);
