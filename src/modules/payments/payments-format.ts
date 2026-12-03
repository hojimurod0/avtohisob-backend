import { UnprocessableEntityException } from '@nestjs/common';
import type { Car, Dealership, Payment, Prisma, Sale } from '@prisma/client';
import { formatCreatedBy } from '../../common/helpers/format.helper.js';
import {
  formatDateString,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import type { GetPaymentsDto } from './dto/get-payments.dto.js';

/**
 * To'lov sanasi: kelajakda emas, sotuvdan oldin emas, avvalgi sotuvda esa 2023-01-01 dan oldin emas.
 * Tekshirilgan sana `YYYY-MM-DD` ko'rinishida qaytadi.
 */
export function assertPaymentDate(
  date: string | undefined,
  sale: Pick<Sale, 'saleDate' | 'isLegacy'>,
) {
  const todayStr = getTashkentToday();
  const dateStr = date ? formatDateString(date) : todayStr;
  const saleDateStr = formatDateString(sale.saleDate);

  if (dateStr > todayStr) {
    throw new UnprocessableEntityException({
      code: 'FUTURE_PAYMENT_DATE',
      message: 'To‘lov sanasi kelajakda bo‘lishi mumkin emas',
    });
  }

  if (dateStr < saleDateStr) {
    throw new UnprocessableEntityException({
      code: 'PAYMENT_BEFORE_SALE',
      message: 'To‘lov sanasi sotuv sanasidan oldin bo‘lishi mumkin emas',
    });
  }

  if (sale.isLegacy && dateStr < '2023-01-01') {
    throw new UnprocessableEntityException({
      code: 'INVALID_PAYMENT_DATE',
      message: 'To‘lov sanasi 2023-01-01 dan oldin bo‘lishi mumkin emas',
    });
  }

  return dateStr;
}

/** GET /payments filtri: bekor qilinmagan to'lovlar, ixtiyoriy sana oralig'i. */
export function buildPaymentsWhere(
  dealershipId: string,
  query: GetPaymentsDto,
): Prisma.PaymentWhereInput {
  const where: Prisma.PaymentWhereInput = {
    dealershipId,
    isVoided: false,
  };

  if (query.from || query.to) {
    const date: Prisma.DateTimeFilter = {};
    if (query.from) date.gte = parseDateString(query.from);
    if (query.to) date.lte = parseDateString(query.to);
    where.date = date;
  }

  return where;
}

type PaymentListRow = Payment & {
  sale: Pick<Sale, 'buyerName' | 'buyerPhone'> & {
    car: Pick<Car, 'model' | 'plate'>;
  };
};

export function formatPaymentListItem(p: PaymentListRow) {
  return {
    id: p.id,
    sale_id: p.saleId,
    buyer_name: p.sale.buyerName,
    buyer_phone: p.sale.buyerPhone,
    car: p.sale.car,
    date: formatDateString(p.date),
    amount: Number(p.amount),
    kind: String(p.kind).toLowerCase(),
    method: String(p.method).toLowerCase(),
    receipt_number: p.receiptNumber,
    note: p.note,
    created_by: formatCreatedBy(p),
    created_at: p.createdAt,
  };
}

type ReceiptSource = Payment & {
  dealership: Pick<Dealership, 'name'>;
  sale: Pick<Sale, 'buyerName'> & {
    car: Pick<Car, 'model' | 'year' | 'plate'>;
  };
};

export function formatReceipt(payment: ReceiptSource) {
  return {
    receipt_number: payment.receiptNumber,
    date: formatDateString(payment.date),
    amount: Number(payment.amount),
    kind: String(payment.kind).toLowerCase(),
    method: String(payment.method).toLowerCase(),
    is_voided: payment.isVoided,
    dealership_name: payment.dealership.name,
    buyer_name: payment.sale.buyerName,
    car: {
      model: payment.sale.car.model,
      year: payment.sale.car.year,
      plate: payment.sale.car.plate,
    },
    received_by: payment.dealership.name,
    created_at: payment.createdAt,
  };
}
