-- P-3: real so'rovlar bo'yicha composite indekslar (ro'yxat tartibi va hisobot sanalari).
-- Bitta ustunli `dealership_id` indekslari composite indeks prefiksi bilan qoplanadi — olib tashlanadi.
-- Faqat indekslar: ma'lumot o'zgarmaydi.

-- cars: GET /cars (dealership_id, deleted_at IS NULL, ORDER BY created_at DESC) va status filtri
CREATE INDEX "cars_dealership_id_created_at_idx" ON "cars"("dealership_id", "created_at");
CREATE INDEX "cars_dealership_id_status_created_at_idx" ON "cars"("dealership_id", "status", "created_at");
DROP INDEX "cars_dealership_id_idx";
DROP INDEX "cars_dealership_id_status_idx";

-- sales: GET /sales (ORDER BY created_at DESC) va kassa hisobotidagi oy bo'yicha son (sale_date)
CREATE INDEX "sales_dealership_id_created_at_idx" ON "sales"("dealership_id", "created_at");
CREATE INDEX "sales_dealership_id_sale_date_idx" ON "sales"("dealership_id", "sale_date");
DROP INDEX "sales_dealership_id_idx";

-- payments: (dealership_id, date) va (dealership_id, idempotency_key) prefiksi qoplaydi
DROP INDEX "payments_dealership_id_idx";

-- notifications: GET /notifications (ORDER BY sent_at DESC)
CREATE INDEX "notifications_dealership_id_sent_at_idx" ON "notifications"("dealership_id", "sent_at");
DROP INDEX "notifications_dealership_id_idx";
