-- `db push` bilan yaratilgan bazalarda seller_passport boshqa uzunlikda bo'lishi mumkin — sxemaga moslashtiriladi.
ALTER TABLE "cars" ALTER COLUMN "seller_passport" TYPE VARCHAR(16);
