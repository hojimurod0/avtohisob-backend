-- AvtoHisob v2: salon xodimlari (F1), kim kiritgani (created_by), mijozga ochiq qarz havolasi (F3).

-- Xodimlar
CREATE TABLE "staff" (
    "id" TEXT NOT NULL,
    "dealership_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "phone" VARCHAR(13) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "position" VARCHAR(60) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "password_changed_at" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "staff_phone_key" ON "staff"("phone");
CREATE INDEX "staff_dealership_id_idx" ON "staff"("dealership_id");
ALTER TABLE "staff" ADD CONSTRAINT "staff_dealership_id_fkey"
    FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Xodim sessiyalari
ALTER TABLE "refresh_tokens" ADD COLUMN "staff_id" TEXT;
CREATE INDEX "refresh_tokens_staff_id_idx" ON "refresh_tokens"("staff_id");
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_staff_id_fkey"
    FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Kim kiritgani
ALTER TABLE "sales" ADD COLUMN "created_by_user_id" VARCHAR(36),
    ADD COLUMN "created_by_name" VARCHAR(120);
ALTER TABLE "payments" ADD COLUMN "created_by_user_id" VARCHAR(36),
    ADD COLUMN "created_by_name" VARCHAR(120);

-- Ochiq qarz havolasi
ALTER TABLE "sales" ADD COLUMN "public_token" VARCHAR(64),
    ADD COLUMN "public_token_at" TIMESTAMP(3);
CREATE UNIQUE INDEX "sales_public_token_key" ON "sales"("public_token");

-- Telefon butun tizimda yagona: egalar (dealerships) va xodimlar (staff) orasida ham.
-- Ilova avval o'zi tekshiradi (409 PHONE_TAKEN); trigger — poyga va qo'lda SQL uchun oxirgi himoya.
CREATE OR REPLACE FUNCTION avtohisob_phone_unique_across() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'staff' THEN
    IF EXISTS (SELECT 1 FROM "dealerships" WHERE "phone" = NEW."phone") THEN
      RAISE EXCEPTION 'phone % already used by a dealership', NEW."phone" USING ERRCODE = '23505';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM "staff" WHERE "phone" = NEW."phone") THEN
      RAISE EXCEPTION 'phone % already used by staff', NEW."phone" USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "staff_phone_unique_across"
    BEFORE INSERT OR UPDATE OF "phone" ON "staff"
    FOR EACH ROW EXECUTE FUNCTION avtohisob_phone_unique_across();
CREATE TRIGGER "dealerships_phone_unique_across"
    BEFORE INSERT OR UPDATE OF "phone" ON "dealerships"
    FOR EACH ROW EXECUTE FUNCTION avtohisob_phone_unique_across();
