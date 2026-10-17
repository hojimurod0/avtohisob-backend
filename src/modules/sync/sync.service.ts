import { Injectable, Logger } from '@nestjs/common';
import { parseDateString } from '../../common/helpers/tashkent-date.helper.js';
import {
  normalizePlate,
  formatReceiptNumber,
} from '../../common/helpers/format.helper.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SyncImportDto } from './dto/sync-import.dto.js';

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(private readonly prisma: PrismaService) {}

  async importLocalData(
    dealershipId: number,
    userId: number,
    dto: SyncImportDto,
  ) {
    this.logger.log(
      `Starting local data import for dealership ${dealershipId}: ${dto.cars?.length || 0} cars, ${dto.sales?.length || 0} sales, ${dto.payments?.length || 0} payments, ${dto.expenses?.length || 0} expenses`,
    );

    const result = await this.prisma.$transaction(
      async (tx) => {
        // 1. Fetch latest saved sync map for idempotency
        const existingSyncLog = await tx.auditLog.findFirst({
          where: { dealershipId, action: 'sync.import_map' },
          orderBy: { id: 'desc' },
        });

        const savedMap: {
          cars: Record<string, number>;
          sales: Record<string, number>;
          payments: Record<string, number>;
          expenses: Record<string, number>;
        } = (existingSyncLog?.payload as any) || {
          cars: {},
          sales: {},
          payments: {},
          expenses: {},
        };

        // 2. Import Cars
        if (dto.cars && Array.isArray(dto.cars)) {
          for (const c of dto.cars) {
            const localId = String(c.id);
            if (savedMap.cars[localId]) continue;

            const plate = (c.plate_number || c.plate || '').trim();
            const plateNormalized = normalizePlate(plate);
            const status =
              c.status?.toLowerCase() === 'sold' ? 'SOLD' : 'STOCK';
            const model = c.model || 'Nomaʼlum';
            const year = Number(c.year) || 2020;
            const color = c.color || 'Oq';
            const price = BigInt(Math.round(Number(c.price || 0)));

            const newCar = await tx.car.create({
              data: {
                dealershipId,
                model,
                year,
                color,
                plate,
                plateNormalized,
                price,
                status: status as any,
              },
            });

            savedMap.cars[localId] = newCar.id;
          }
        }

        // 3. Import Expenses
        if (dto.expenses && Array.isArray(dto.expenses)) {
          for (const e of dto.expenses) {
            const localId = String(e.id);
            if (savedMap.expenses[localId]) continue;

            const serverCarId = savedMap.cars[String(e.car_id)];
            if (!serverCarId) continue;

            const amount = BigInt(Math.round(Number(e.amount || 0)));
            const date = e.date ? parseDateString(e.date) : new Date();
            const title = e.note || e.title || 'Xarajat';

            const newExpense = await tx.carExpense.create({
              data: {
                dealershipId,
                carId: serverCarId,
                amount,
                date,
                title,
              },
            });

            savedMap.expenses[localId] = newExpense.id;
          }
        }

        // 4. Import Sales
        if (dto.sales && Array.isArray(dto.sales)) {
          for (const s of dto.sales) {
            const localId = String(s.id);
            if (savedMap.sales[localId]) continue;

            const serverCarId = savedMap.cars[String(s.car_id)];
            if (!serverCarId) continue;

            const buyerName = s.buyer_name || 'Nomaʼlum';
            const buyerPhone = s.buyer_phone || '';
            const saleDate = s.date ? parseDateString(s.date) : new Date();
            const price = BigInt(Math.round(Number(s.price || 0)));
            const downPayment = BigInt(Math.round(Number(s.down_payment || 0)));
            const actualDownPayment =
              s.actual_down_payment !== undefined &&
              s.actual_down_payment !== null
                ? BigInt(Math.round(Number(s.actual_down_payment)))
                : null;
            const type = s.type?.toLowerCase() === 'plan' ? 'PLAN' : 'CASH';
            const months = Number(s.months || 0);
            const firstDueDate = s.first_due_date
              ? parseDateString(s.first_due_date)
              : null;
            const monthlyPayment = BigInt(
              Math.round(Number(s.monthly_payment || 0)),
            );
            const lastPayment = BigInt(Math.round(Number(s.last_payment || 0)));
            const financed = BigInt(Math.round(Number(s.financed || 0)));
            const statusUpper = s.status?.toUpperCase();
            const status =
              statusUpper === 'CLOSED' || statusUpper === 'CANCELLED'
                ? statusUpper
                : 'ACTIVE';
            const promiseDate = s.promise_date
              ? parseDateString(s.promise_date)
              : null;
            const promiseNote = s.promise_note || '';
            const note = s.note || '';

            const newSale = await tx.sale.create({
              data: {
                dealershipId,
                carId: serverCarId,
                buyerName,
                buyerPhone,
                saleDate,
                price,
                downPayment,
                actualDownPayment,
                type: type as any,
                months,
                firstDueDate,
                monthlyPayment,
                lastPayment,
                financed,
                status: status as any,
                promiseDate,
                promiseNote,
                note,
                createdBy: userId,
              },
            });

            savedMap.sales[localId] = newSale.id;
          }
        }

        // 5. Import Payments
        if (dto.payments && Array.isArray(dto.payments)) {
          for (const p of dto.payments) {
            const localId = String(p.id);
            if (savedMap.payments[localId]) continue;

            const serverSaleId = savedMap.sales[String(p.sale_id)];
            if (!serverSaleId) continue;

            let receiptNumber = p.receipt_number;
            if (!receiptNumber) {
              const updatedDealer = await tx.dealership.update({
                where: { id: dealershipId },
                data: { receiptCounter: { increment: 1 } },
              });
              receiptNumber = formatReceiptNumber(updatedDealer.receiptCounter);
            }

            const pDate = p.date ? parseDateString(p.date) : new Date();
            const amount = BigInt(Math.round(Number(p.amount || 0)));
            const kindUpper = p.kind?.toUpperCase();
            const kind =
              kindUpper === 'DOWN' || kindUpper === 'CASH'
                ? kindUpper
                : 'INSTALLMENT';
            const methodUpper = p.method?.toUpperCase();
            const method =
              methodUpper === 'CARD' || methodUpper === 'TRANSFER'
                ? methodUpper
                : 'CASH';
            const isVoided = Boolean(p.is_voided);
            const voidReason = p.void_reason || '';
            const voidedAt = p.voided_at ? new Date(p.voided_at) : null;

            const newPayment = await tx.payment.create({
              data: {
                dealershipId,
                saleId: serverSaleId,
                date: pDate,
                amount,
                kind: kind as any,
                method: method as any,
                note: p.note || '',
                receiptNumber,
                isVoided,
                voidReason,
                voidedAt,
                createdBy: userId,
              },
            });

            savedMap.payments[localId] = newPayment.id;
          }
        }

        // 6. Record updated sync map for idempotency
        await tx.auditLog.create({
          data: {
            dealershipId,
            userId,
            action: 'sync.import_map',
            entity: 'sync',
            payload: savedMap,
          },
        });

        return savedMap;
      },
      { timeout: 30000 },
    );

    return {
      id_map: result,
    };
  }
}
