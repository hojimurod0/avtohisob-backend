// Excel hisoboti uchun ma'lumotlarni bazadan o'qiydi (faqat o'qish, bitta izchil snapshot).
// Qarz, to'langan va muddati o'tgan summalar ilovaning o'zidagi SaleSummaryService bilan hisoblanadi
// (dist/ ichidagi tayyor kod), shuning uchun Excel ilova ko'rsatadigan raqamlar bilan bir xil bo'ladi.
import pg from 'pg';
import { SaleSummaryService } from '../../../dist/common/services/sale-summary.service.js';
import { getTashkentToday } from '../../../dist/common/helpers/tashkent-date.helper.js';

const toNumber = (v) => (v == null ? 0 : Number(v));

const group = (rows, key) => {
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row[key])) map.set(row[key], []);
    map.get(row[key]).push(row);
  }
  return map;
};

// Har bir so'rov faqat bitta dilerning ($1) ma'lumotini oladi: bir serverda bir nechta avtosalon bor,
// hisobot esa shu salonning o'z chatiga boradi — boshqa salon ma'lumoti aralashmasligi shart.
const QUERIES = {
  dealer: 'SELECT name FROM dealerships WHERE id = $1',
  cars: `SELECT id, model, year, plate, status, price, seller_name, seller_phone,
                to_char(created_at, 'YYYY-MM-DD') AS created_at
           FROM cars WHERE dealership_id = $1 AND deleted_at IS NULL`,
  sales: `SELECT id, car_id, buyer_name, buyer_phone, type, status, currency, price, down_payment,
                 actual_down_payment, months, note,
                 to_char(sale_date, 'YYYY-MM-DD') AS sale_date,
                 to_char(first_due_date, 'YYYY-MM-DD') AS first_due_date
            FROM sales WHERE dealership_id = $1`,
  payments: `SELECT sale_id, receipt_number, kind, method, amount, contract_amount, currency, is_voided,
                    void_reason, note, to_char(date, 'YYYY-MM-DD') AS date
               FROM payments WHERE dealership_id = $1`,
  schedules: `SELECT ss.sale_id, ss.amount, to_char(ss.due_date, 'YYYY-MM-DD') AS due_date
                FROM sale_schedules ss JOIN sales s ON s.id = ss.sale_id
               WHERE s.dealership_id = $1
               ORDER BY ss.sale_id, ss.number`,
};

async function fetchRows(connectionString, dealershipId) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const rows = {};
    for (const [key, sql] of Object.entries(QUERIES)) {
      rows[key] = (await client.query(sql, [dealershipId])).rows;
    }
    await client.query('COMMIT');
    return rows;
  } finally {
    await client.end();
  }
}

/** Bitta dilerning hisobot ma'lumotlari. `dealershipId` majburiy — diler topilmasa xato. */
export async function loadReportData(connectionString, dealershipId) {
  if (!dealershipId) throw new Error('loadReportData: dealershipId (REPORT_DEALERSHIP_ID) majburiy');
  const rows = await fetchRows(connectionString, dealershipId);
  if (!rows.dealer[0]) throw new Error(`Diler topilmadi: ${dealershipId}`);
  const today = getTashkentToday();
  const summaries = new SaleSummaryService();
  const paymentsBySale = group(rows.payments, 'sale_id');
  const schedulesBySale = group(rows.schedules, 'sale_id');
  const carById = new Map(rows.cars.map((c) => [c.id, c]));

  const sales = rows.sales.map((s) => {
    const salePayments = paymentsBySale.get(s.id) || [];
    const summary = summaries.calculateSaleSummary(
      {
        type: s.type,
        saleDate: s.sale_date,
        price: toNumber(s.price),
        downPayment: toNumber(s.down_payment),
        actualDownPayment: s.actual_down_payment == null ? null : toNumber(s.actual_down_payment),
        months: s.months,
        firstDueDate: s.first_due_date,
        schedules: (schedulesBySale.get(s.id) || []).map((x) => ({ amount: toNumber(x.amount), dueDate: x.due_date })),
      },
      salePayments.map((p) => ({
        amount: toNumber(p.amount),
        kind: p.kind,
        contractAmount: p.contract_amount == null ? null : toNumber(p.contract_amount),
        isVoided: p.is_voided,
      })),
      today,
    );
    return {
      id: s.id,
      car: carById.get(s.car_id) || null,
      buyer: s.buyer_name,
      phone: s.buyer_phone,
      type: s.type,
      status: s.status,
      currency: s.currency || 'USD',
      saleDate: s.sale_date,
      price: toNumber(s.price),
      downPayment: toNumber(s.down_payment),
      months: summary.schedule.length || s.months,
      note: s.note,
      summary,
    };
  });
  const saleById = new Map(sales.map((s) => [s.id, s]));

  const payments = rows.payments.map((p) => {
    const sale = saleById.get(p.sale_id) || null;
    return {
      sale,
      date: p.date,
      receipt: p.receipt_number,
      kind: p.kind,
      method: p.method,
      amount: toNumber(p.contract_amount ?? p.amount),
      currency: sale ? sale.currency : p.currency,
      voided: p.is_voided,
      voidReason: p.void_reason,
      note: p.note,
    };
  });

  const cars = rows.cars.map((c) => ({
    ...c,
    year: toNumber(c.year),
    price: toNumber(c.price),
    sale: sales.find((s) => s.car && s.car.id === c.id && s.status !== 'CANCELLED') || null,
  }));

  return { today, dealerName: rows.dealer[0]?.name ?? '', cars, sales, payments };
}

/**
 * Barcha salonlar bitta hisobotda (platforma egasi uchun). Har yozuvga `salon` (salon nomi) qo'shiladi,
 * `salons` — salon bo'yicha alohida ma'lumot ("Salonlar" varag'i uchun).
 */
export async function loadAllReportData(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  let dealers;
  try {
    dealers = (await client.query('SELECT id, name FROM dealerships ORDER BY name, id')).rows;
  } finally {
    await client.end();
  }
  const salons = [];
  for (const d of dealers) {
    const data = await loadReportData(connectionString, d.id);
    const salon = d.name || d.id;
    for (const list of [data.cars, data.sales, data.payments]) for (const row of list) row.salon = salon;
    salons.push({ name: salon, ...data });
  }
  return {
    today: getTashkentToday(),
    dealerName: `Barcha salonlar (${salons.length})`,
    multi: true,
    salons,
    cars: salons.flatMap((s) => s.cars),
    sales: salons.flatMap((s) => s.sales),
    payments: salons.flatMap((s) => s.payments),
  };
}
