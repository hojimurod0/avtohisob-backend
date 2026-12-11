-- M-1: bekor qilishda qaytarilgan summa sotuvda saqlanadi; to'lovlar endi void qilinmaydi.
-- Eski bekor qilingan sotuvlarda bu ustunlar NULL qoladi (ularning to'lovlari avvalgidek void).
ALTER TABLE "sales"
  ADD COLUMN "refund_amount" BIGINT,
  ADD COLUMN "refund_date" DATE,
  ADD COLUMN "refund_by_user_id" VARCHAR(36),
  ADD COLUMN "refund_by_name" VARCHAR(120),
  ADD COLUMN "cancel_reason" VARCHAR(255);
