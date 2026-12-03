import { ForbiddenException } from '@nestjs/common';

/** Tokendagi rollar: egasi va xodim. `request.user.role` katta harfda. */
export const ROLE_OWNER = 'OWNER';
export const ROLE_STAFF = 'STAFF';

/** JwtStrategy qaytaradigan joriy foydalanuvchi (`request.user`). */
export interface AuthUser {
  /** Egasida — diler id, xodimda — staff id. */
  id: string;
  userId: string;
  dealershipId: string;
  dealership_id: string;
  phone: string;
  /** 'OWNER' | 'STAFF' (eski tokenlarda 'ADMIN' ham bo'lishi mumkin — egasi hisoblanadi). */
  role: string;
  /** Foydalanuvchi ismi: egasida salon egasining ismi yoki salon nomi, xodimda xodim ismi. */
  name: string;
  dealershipName: string;
  isStaff: boolean;
  isActive: boolean;
}

/** Sotuv/to'lovni kim kiritgani (`created_by_user_id`, `created_by_name`). */
export interface Actor {
  userId: string;
  name: string;
}

export function isStaffUser(user: { role?: unknown } | null | undefined) {
  return String(user?.role ?? '').toUpperCase() === ROLE_STAFF;
}

export function actorOf(user: AuthUser | null | undefined): Actor | undefined {
  if (!user?.userId) return undefined;
  return { userId: user.userId, name: (user.name || '').slice(0, 120) };
}

export function forbiddenForStaff() {
  return new ForbiddenException({
    code: 'FORBIDDEN_FOR_STAFF',
    message: 'Bu amal faqat salon egasiga ruxsat etilgan',
  });
}

/** Bazadagi trigger xatosi: telefon egalar (dealerships) va xodimlar (staff) orasida yagona. */
export function isCrossPhoneConflict(err: unknown) {
  const msg = err instanceof Error ? err.message : '';
  return /already used by (a dealership|staff)/.test(msg);
}

/** "Mashina olingan narxi" — mashinaning olingan narxi xarajat sifatida saqlanadi (veb `lib/costs.ts` bilan bir xil). */
export const PURCHASE_EXPENSE_TITLE = 'Mashina olingan narxi';

export function isPurchaseExpenseTitle(title: unknown) {
  return (
    typeof title === 'string' &&
    title.trim().toLowerCase() === PURCHASE_EXPENSE_TITLE.toLowerCase()
  );
}

/**
 * Xodim javobida HECH QACHON bo'lmaydigan kalitlar — faqat salon bo'yicha UMUMIY (agregat) ko'rsatkichlar.
 * v3 qarori (S-4): xodim individual mashina tannarxi (`purchase_price`, `cost_total`), xarajatlari
 * (`total_expenses`, `expenses_total`, "Mashina olingan narxi" yozuvi) va sotuv foydasini (`profit`) KO'RADI.
 * Umumiy foyda/xarajat/kassa endpointlari `@OwnerOnly()` bilan yopiq; bu ro'yxat — ikkinchi himoya qatlami
 * (kelajakda xodimga ochiq javobga tasodifan umumiy ko'rsatkich qo'shilsa).
 */
export const STAFF_HIDDEN_KEYS = new Set([
  'net_profit',
  'netProfit',
  'gross_profit',
  'grossProfit',
  'total_profit',
  'totalProfit',
  'profit_total',
  'profitTotal',
  'overheads_total',
  'overheadsTotal',
  'total_overheads',
  'totalOverheads',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Xodimga ketadigan javobdan salon bo'yicha umumiy ko'rsatkich kalitlarini olib tashlaydi. Asl obyekt o'zgarmaydi.
 * Oddiy obyekt/massiv bo'lmagan qiymatlar (Buffer, StreamableFile, Date) tegilmasdan qaytadi.
 */
export function stripForStaff<T>(value: T, depth = 0): T {
  if (depth > 12) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripForStaff(item, depth + 1)) as unknown as T;
  }
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (STAFF_HIDDEN_KEYS.has(key)) continue;
    out[key] = stripForStaff(v, depth + 1);
  }
  return out as T;
}
