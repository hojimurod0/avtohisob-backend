import { UnprocessableEntityException } from '@nestjs/common';
import { formatDateString } from './tashkent-date.helper.js';

export const UZBEK_MONTH_NAMES: Record<string, string> = {
  '01': 'Yanvar',
  '02': 'Fevral',
  '03': 'Mart',
  '04': 'Aprel',
  '05': 'May',
  '06': 'Iyun',
  '07': 'Iyul',
  '08': 'Avgust',
  '09': 'Sentyabr',
  '10': 'Oktyabr',
  '11': 'Noyabr',
  '12': 'Dekabr',
};

/**
 * Returns Uzbek month name by month number ("01" -> "Yanvar", 11 -> "Noyabr")
 */
export function getUzbekMonthName(month: string | number): string {
  const key = String(month).padStart(2, '0');
  return UZBEK_MONTH_NAMES[key] || '';
}

/**
 * Formats number or bigint with space separators (e.g. 15000000 -> "15 000 000")
 */
export function formatNumber(amount: number | bigint): string {
  return Number(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Summa: dollar belgisi oldinda, minglar bo'sh joy bilan — ilovalardagi ko'rinish bilan bir xil
 * (4550 → "$4 550", -120 → "-$120").
 */
export function formatMoney(amount: number | bigint): string {
  const n = Number(amount);
  const parts = Math.abs(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  return `${n < 0 ? '-' : ''}$${parts}`;
}

/**
 * Normalizes vehicle license plate number by removing all whitespace and converting to uppercase
 * e.g., "01 A 123 AA" -> "01A123AA"
 */
export function normalizePlate(plate: string | null | undefined): string {
  if (!plate) return '';
  return plate.replace(/\s+/g, '').toUpperCase();
}

export const SPECIAL_PLATES = new Set([
  'RAQAMSIZ',
  'BEZNOMER',
  'BEZ_NOMER',
  'BEZ-NOMER',
  'BEZ',
  'NOPLATE',
  'NO_PLATE',
  '-',
  '',
]);

/**
 * Checks if a vehicle license plate is a placeholder/special plate (e.g., numberless or transit)
 * where uniqueness checks in stock should NOT be applied.
 */
export function isSpecialPlate(plate: string | null | undefined): boolean {
  if (!plate) return true;
  const p = normalizePlate(plate);
  if (!p) return true;
  if (SPECIAL_PLATES.has(p)) return true;
  if (
    p.startsWith('RAQAMSIZ') ||
    p.startsWith('BEZNOMER') ||
    p.startsWith('TRANZIT') ||
    p.startsWith('TRANSIT')
  ) {
    return true;
  }
  return false;
}

/**
 * Normalizes phone number into international standard e.g. "+998901234567"
 */
export function normalizePhone(phone: string | null | undefined): string {
  if (!phone) return '';

  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('998') && digits.length === 12) {
    return `+${digits}`;
  }

  if (digits.length === 9) {
    return `+998${digits}`;
  }

  return phone.startsWith('+') ? phone : `+${digits}`;
}

/**
 * Formats phone number for display e.g. "+998 90 123 45 67"
 */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');

  if (digits.length === 12 && digits.startsWith('998')) {
    return `+${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 10)} ${digits.slice(10, 12)}`;
  }

  return phone;
}

/**
 * Formats sequential dealership receipt counter into standard "KVT-000031"
 */
export function formatReceiptNumber(counter: number): string {
  return `KVT-${String(counter).padStart(6, '0')}`;
}

export interface SaleReportParams {
  dealershipName: string;
  saleDate: string; // "DD.MM.YYYY"
  buyerName: string;
  buyerPhone?: string | null;
  carModel: string;
  carYear: number;
  carPlate: string;
  isPlan: boolean;
  months?: number;
  price: number | bigint;
  downPayment?: number | bigint;
  monthlyPayment?: number | bigint;
  remaining?: number | bigint;
}

/**
 * Generates ready-to-send sale summary text (Telegram yoki hisobchiga yuborish uchun)
 * Matches Technical Specification Section 8
 */
export function generateSaleReportText(p: SaleReportParams): string {
  const typeText = p.isPlan ? `Nasiya, ${p.months || 0} oy` : 'Naqd';
  const phoneText = p.buyerPhone ? `, ${formatPhone(p.buyerPhone)}` : '';

  let text = `Yangi sotuv — ${p.dealershipName}\n`;
  text += `Sana: ${p.saleDate}\n`;
  text += `Xaridor: ${p.buyerName}${phoneText}\n`;
  text += `Mashina: ${p.carModel}, ${p.carYear}, ${p.carPlate}\n`;
  text += `Toʻlov: ${typeText}\n`;
  text += `Narxi: ${formatMoney(p.price)}\n`;

  if (p.isPlan) {
    text += `Boshlangʻich: ${formatMoney(p.downPayment ?? 0)}\n`;
    text += `Har oy: ${formatMoney(p.monthlyPayment ?? 0)}\n`;
    text += `Qoldiq: ${formatMoney(p.remaining ?? 0)}`;
  }

  return text;
}

export interface RawPayment {
  id: string;
  saleId: string;
  date: Date | string;
  amount: bigint | number | any;
  kind: string | any;
  method: string | any;
  note?: string | null;
  currency?: string | null;
  exchangeRate?: unknown;
  contractAmount?: bigint | number | any;
  receiptNumber?: string | null;
  isVoided?: boolean;
  voidReason?: string | null;
  voidedAt?: Date | string | null;
  createdByUserId?: string | null;
  createdByName?: string | null;
  createdAt: Date | string;
}

/** Kim kiritgani: `{ id, name }` yoki (eski yozuvlarda) `null`. */
export function formatCreatedBy(row: {
  createdByUserId?: string | null;
  createdByName?: string | null;
}) {
  return row.createdByUserId
    ? { id: row.createdByUserId, name: row.createdByName ?? '' }
    : null;
}

/**
 * Normalizes payment record into standard API response format
 */
export function formatPaymentItem(p: RawPayment) {
  return {
    id: p.id,
    sale_id: p.saleId,
    date: formatDateString(p.date),
    amount: Number(p.amount),
    kind: String(p.kind).toLowerCase(),
    method: String(p.method).toLowerCase(),
    note: p.note ?? null,
    currency: p.currency ?? 'USD',
    exchange_rate: Number(p.exchangeRate ?? 1),
    contract_amount:
      p.contractAmount !== null && p.contractAmount !== undefined
        ? Number(p.contractAmount)
        : null,
    receipt_number: p.receiptNumber ?? null,
    is_voided: Boolean(p.isVoided),
    void_reason: p.voidReason ?? null,
    voided_at: p.voidedAt ?? null,
    created_by: formatCreatedBy(p),
    created_at: p.createdAt,
  };
}

export interface OverdueSaleSource {
  id: string;
  buyerName: string;
  buyerPhone: string;
  car: { model: string; plate: string };
}

/**
 * Normalizes an overdue debtor item for debtors and reports
 */
export function formatOverdueItem(
  sale: OverdueSaleSource,
  amount: number,
  overdueDays: number,
) {
  return {
    sale_id: sale.id,
    buyer_name: sale.buyerName,
    buyer_phone: sale.buyerPhone,
    car: {
      model: sale.car.model,
      plate: sale.car.plate,
    },
    amount,
    overdue_days: overdueDays,
  };
}

/**
 * Normalizes passport / ID-card number by stripping whitespace and converting to uppercase
 */
export function normalizePassportNumber(val?: string | null): string {
  if (!val) return '';
  return val.replace(/\s+/g, '').toUpperCase();
}

/**
 * Validates passport number (e.g. AD1234567).
 * Throws 422 if invalid and non-empty. Returns normalized uppercase string.
 */
export function validatePassportNumber(val?: string | null): string {
  if (!val || val.trim() === '') return '';
  const normalized = normalizePassportNumber(val);

  if (!/^[A-Z]{2}[0-9]{7}$/.test(normalized)) {
    throw new UnprocessableEntityException({
      code: 'INVALID_PASSPORT_NUMBER',
      message: 'Karta raqami: 2 ta harf va 7 ta raqam (masalan: AD1234567)',
    });
  }

  return normalized;
}

/**
 * Validates passport PINFL / JShShIR (14 digits starting with 1-6).
 * Throws 422 if invalid and non-empty. Returns trimmed string.
 */
export function validatePassportPinfl(val?: string | null): string {
  if (!val || val.trim() === '') return '';
  const pinfl = val.replace(/\s+/g, '');

  if (!/^[1-6][0-9]{13}$/.test(pinfl)) {
    throw new UnprocessableEntityException({
      code: 'INVALID_PASSPORT_PINFL',
      message: 'JShShIR 14 ta raqamdan iborat bo‘lishi kerak',
    });
  }

  return pinfl;
}

/**
 * JPEG / PNG / WebP ni fayl boshidagi imzodan aniqlaydi; boshqa narsa — null.
 */
export function detectImageMime(
  buf?: Buffer,
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return 'image/jpeg';
  if (
    buf
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';

  return null;
}

/**
 * Summani n ta butun qismga bo'ladi: hammasi teng, qoldiq oxirgisiga (nasiya hisobidagi qoida bilan bir xil).
 * splitEvenly(1000, 3) → [333, 333, 334]
 */
export function splitEvenly(total: number, parts: number): number[] {
  if (parts <= 0 || total <= 0) return [];
  const base = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, i) =>
    i === parts - 1 ? total - base * (parts - 1) : base,
  );
}
