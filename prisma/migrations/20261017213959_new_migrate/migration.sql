-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'ADMIN');

-- CreateEnum
CREATE TYPE "CarStatus" AS ENUM ('STOCK', 'SOLD');

-- CreateEnum
CREATE TYPE "SaleType" AS ENUM ('CASH', 'PLAN');

-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('ACTIVE', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentKind" AS ENUM ('DOWN', 'INSTALLMENT', 'CASH');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'TRANSFER');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('ANDROID', 'IOS');

-- CreateTable
CREATE TABLE "dealerships" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(13) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'OWNER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "accountant_phone" VARCHAR(13),
    "accountant_telegram_chat_id" VARCHAR(40),
    "reminder_enabled" BOOLEAN NOT NULL DEFAULT true,
    "reminder_time" VARCHAR(5) NOT NULL DEFAULT '09:00',
    "receipt_counter" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dealerships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" SERIAL NOT NULL,
    "dealership_id" INTEGER NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cars" (
    "id" SERIAL NOT NULL,
    "dealership_id" INTEGER NOT NULL,
    "model" VARCHAR(80) NOT NULL,
    "year" SMALLINT NOT NULL,
    "plate" VARCHAR(16) NOT NULL,
    "plate_normalized" VARCHAR(16) NOT NULL,
    "status" "CarStatus" NOT NULL DEFAULT 'STOCK',
    "price" BIGINT NOT NULL DEFAULT 0,
    "purchase_price" BIGINT NOT NULL DEFAULT 0,
    "mileage" INTEGER,
    "color" VARCHAR(30) NOT NULL DEFAULT '',
    "vin" VARCHAR(20) NOT NULL DEFAULT '',
    "photo" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "cars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "car_expenses" (
    "id" SERIAL NOT NULL,
    "dealership_id" INTEGER NOT NULL,
    "car_id" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "amount" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "car_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales" (
    "id" SERIAL NOT NULL,
    "dealership_id" INTEGER NOT NULL,
    "car_id" INTEGER NOT NULL,
    "buyer_name" VARCHAR(80) NOT NULL,
    "buyer_phone" VARCHAR(13) NOT NULL DEFAULT '',
    "passport_photo" TEXT NOT NULL DEFAULT '',
    "type" "SaleType" NOT NULL,
    "sale_date" DATE NOT NULL,
    "price" BIGINT NOT NULL,
    "down_payment" BIGINT NOT NULL DEFAULT 0,
    "actual_down_payment" BIGINT,
    "months" SMALLINT NOT NULL DEFAULT 0,
    "first_due_date" DATE,
    "rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "monthly_payment" BIGINT NOT NULL DEFAULT 0,
    "last_payment" BIGINT NOT NULL DEFAULT 0,
    "financed" BIGINT NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'UZS',
    "note" TEXT NOT NULL DEFAULT '',
    "promise_date" DATE,
    "promise_note" TEXT NOT NULL DEFAULT '',
    "status" "SaleStatus" NOT NULL DEFAULT 'ACTIVE',
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" SERIAL NOT NULL,
    "dealership_id" INTEGER NOT NULL,
    "sale_id" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "kind" "PaymentKind" NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "note" TEXT NOT NULL DEFAULT '',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'UZS',
    "exchange_rate" DECIMAL(10,4) NOT NULL DEFAULT 1,
    "contract_amount" BIGINT,
    "receipt_number" VARCHAR(20) NOT NULL,
    "is_voided" BOOLEAN NOT NULL DEFAULT false,
    "void_reason" TEXT NOT NULL DEFAULT '',
    "voided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_tokens" (
    "id" SERIAL NOT NULL,
    "dealership_id" INTEGER NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "platform" "DevicePlatform" NOT NULL DEFAULT 'ANDROID',
    "app_version" VARCHAR(40),
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" SERIAL NOT NULL,
    "dealership_id" INTEGER NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMP(3),
    "dedupe_key" VARCHAR(120),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" SERIAL NOT NULL,
    "dealership_id" INTEGER NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "entity" VARCHAR(80) NOT NULL,
    "entity_id" INTEGER,
    "payload" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dealerships_phone_key" ON "dealerships"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_dealership_id_idx" ON "refresh_tokens"("dealership_id");

-- CreateIndex
CREATE INDEX "cars_dealership_id_idx" ON "cars"("dealership_id");

-- CreateIndex
CREATE INDEX "cars_dealership_id_status_idx" ON "cars"("dealership_id", "status");

-- CreateIndex
CREATE INDEX "cars_dealership_id_plate_normalized_idx" ON "cars"("dealership_id", "plate_normalized");

-- CreateIndex
CREATE INDEX "car_expenses_dealership_id_idx" ON "car_expenses"("dealership_id");

-- CreateIndex
CREATE INDEX "car_expenses_car_id_idx" ON "car_expenses"("car_id");

-- CreateIndex
CREATE INDEX "sales_dealership_id_idx" ON "sales"("dealership_id");

-- CreateIndex
CREATE INDEX "sales_dealership_id_status_idx" ON "sales"("dealership_id", "status");

-- CreateIndex
CREATE INDEX "sales_car_id_idx" ON "sales"("car_id");

-- CreateIndex
CREATE INDEX "payments_dealership_id_idx" ON "payments"("dealership_id");

-- CreateIndex
CREATE INDEX "payments_sale_id_idx" ON "payments"("sale_id");

-- CreateIndex
CREATE INDEX "payments_dealership_id_date_idx" ON "payments"("dealership_id", "date");

-- CreateIndex
CREATE INDEX "payments_receipt_number_idx" ON "payments"("receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_token_key" ON "device_tokens"("token");

-- CreateIndex
CREATE INDEX "device_tokens_dealership_id_idx" ON "device_tokens"("dealership_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");

-- CreateIndex
CREATE INDEX "notifications_dealership_id_idx" ON "notifications"("dealership_id");

-- CreateIndex
CREATE INDEX "notifications_dealership_id_read_at_idx" ON "notifications"("dealership_id", "read_at");

-- CreateIndex
CREATE INDEX "audit_log_dealership_id_idx" ON "audit_log"("dealership_id");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cars" ADD CONSTRAINT "cars_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "car_expenses" ADD CONSTRAINT "car_expenses_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "car_expenses" ADD CONSTRAINT "car_expenses_car_id_fkey" FOREIGN KEY ("car_id") REFERENCES "cars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_car_id_fkey" FOREIGN KEY ("car_id") REFERENCES "cars"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
