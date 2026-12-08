// Excel hisoboti: har bir varaq filtr tugmali jadval (Excel Table) bo'lib, jami qatori filtrga qarab qayta hisoblanadi.
// Shaxsiy hujjat ma'lumotlari (pasport, JSHSHIR, rasm yo'llari) hisobotga ATAYIN kiritilmaydi —
// ular faqat GPG bilan shifrlangan to'liq zaxirada qoladi.
import ExcelJS from 'exceljs';

const SALE_TYPE = { CASH: 'Naqd', PLAN: 'Muddatli' };
const SALE_STATUS = { ACTIVE: 'Faol', CLOSED: 'Yopilgan', CANCELLED: 'Bekor qilingan' };
const CAR_STATUS = { STOCK: 'Omborda', SOLD: 'Sotilgan' };
const PAYMENT_KIND = { DOWN: "Boshlang'ich", INSTALLMENT: 'Oylik', CASH: 'Naqd' };
const PAYMENT_METHOD = { CASH: 'Naqd', CARD: 'Karta', TRANSFER: "O'tkazma" };
const SCHEDULE_STATE = { paid: "To'langan", partial: 'Qisman', overdue: "Muddati o'tgan", upcoming: 'Kutilmoqda' };
const MONTHS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];

const FORMATS = { money: '#,##0', date: 'dd.mm.yyyy', percent: '0%', int: '0' };
const COLORS = { header: 'FF1F4E79', headerText: 'FFFFFFFF', bad: 'FFC00000', badFill: 'FFFDE2E2', good: 'FF1E7B34', goodFill: 'FFE3F4E7', info: 'FF1F4E79', infoFill: 'FFDDEBF7', bar: 'FF2A78D6' };

// Excel jadval ustun nomlarida va varaq nomlarida ASCII ' belgisi formulalarni buzishi mumkin,
// shuning uchun sarlavhalarda uning o'rniga bir xil ko'rinishdagi ‘ ishlatiladi.
const heading = (text) => text.replace(/'/g, '‘');

const toDate = (iso) => (iso ? new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))) : null);
const monthKey = (iso) => iso.slice(0, 7);
const monthLabel = (key) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: COLORS.headerText } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.header } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
}

const colorRule = (text, topLeft, color, fill) => ({
  type: 'containsText',
  operator: 'containsText',
  text,
  formulae: [`NOT(ISERROR(SEARCH("${text}",${topLeft})))`],
  style: { font: { bold: true, color: { argb: color } }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: fill } } },
});

/**
 * columns: [{ header, value(row), type?: 'money'|'date'|'percent'|'int', total?: 'sum', alert?: true,
 *             badges?: { [matnda uchraydigan so'z]: 'bad'|'good'|'info' } }]
 */
function addTableSheet(wb, { name, tableName, columns, rows, salon }) {
  // Bir nechta salon bitta hisobotda bo'lsa — birinchi ustun "Salon".
  if (salon) columns = [{ header: 'Salon', value: salon }, ...columns];
  const ws = wb.addWorksheet(heading(name));
  const headers = columns.map((c) => heading(c.header));

  if (!rows.length) {
    styleHeader(ws.addRow(headers));
    ws.addRow(["Ma'lumot yo'q"]);
    columns.forEach((_, i) => { ws.getColumn(i + 1).width = 18; });
    return;
  }

  const values = rows.map((row) => columns.map((c) => c.value(row)));
  const hasTotals = columns.some((c) => c.total);
  ws.addTable({
    name: tableName,
    ref: 'A1',
    headerRow: true,
    totalsRow: hasTotals,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: columns.map((c, i) => ({
      name: headers[i],
      filterButton: true,
      ...(c.total ? { totalsRowFunction: c.total } : i === 0 && hasTotals ? { totalsRowLabel: 'Jami:' } : {}),
    })),
    rows: values,
  });

  const lastRow = rows.length + 1;
  if (hasTotals) {
    // Fayl Excelda "Himoyalangan ko'rinish"da ochilganda formulalar qayta hisoblanmaydi,
    // shuning uchun "Jami" qatoriga tayyor natija ham yoziladi.
    columns.forEach((c, i) => {
      if (!c.total) return;
      const result = values.reduce((acc, v) => acc + (Number(v[i]) || 0), 0);
      ws.getCell(lastRow + 1, i + 1).value = { formula: `SUBTOTAL(109,${tableName}[${headers[i]}])`, result };
    });
  }
  columns.forEach((c, i) => {
    const letter = ws.getColumn(i + 1).letter;
    const width = Math.max(headers[i].length + 4, ...values.map((v) => String(v[i] instanceof Date ? 'dd.mm.yyyy' : v[i] ?? '').length + 2));
    ws.getColumn(i + 1).width = Math.min(46, width);
    if (c.type) {
      for (let r = 2; r <= lastRow + (hasTotals ? 1 : 0); r++) ws.getCell(`${letter}${r}`).numFmt = FORMATS[c.type];
    }
    const range = `${letter}2:${letter}${lastRow}`;
    if (c.alert) {
      ws.addConditionalFormatting({
        ref: range,
        rules: [{ type: 'cellIs', operator: 'greaterThan', formulae: [0], style: { font: { bold: true, color: { argb: COLORS.bad } }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.badFill } } } }],
      });
    }
    if (c.badges) {
      const palette = { bad: [COLORS.bad, COLORS.badFill], good: [COLORS.good, COLORS.goodFill], info: [COLORS.info, COLORS.infoFill] };
      ws.addConditionalFormatting({
        ref: range,
        rules: Object.entries(c.badges).map(([text, tone]) => colorRule(text, `${letter}2`, ...palette[tone])),
      });
    }
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

function currenciesOf(data) {
  const paid = new Map();
  for (const s of data.sales) paid.set(s.currency, (paid.get(s.currency) || 0) + s.summary.paid);
  const list = [...paid.keys()].sort((a, b) => paid.get(b) - paid.get(a));
  return list.length ? list : ['USD'];
}

function monthKeys(data) {
  const dates = [...data.payments.map((p) => p.date), ...data.sales.map((s) => s.saleDate)].filter(Boolean).sort();
  if (!dates.length) return [];
  const keys = [];
  let [year, month] = monthKey(dates[0]).split('-').map(Number);
  const [endYear, endMonth] = monthKey(data.today).split('-').map(Number);
  while (year < endYear || (year === endYear && month <= endMonth)) {
    keys.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return keys.slice(-24);
}

function addOverviewSheet(wb, data, backupLabel) {
  const ws = wb.addWorksheet('Umumiy');
  [34, 24, 18, 18, 18].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.getCell('A1').value = 'AvtoHisob — zaxira hisoboti';
  ws.getCell('A1').font = { bold: true, size: 18 };
  ws.getCell('A2').value = `Sana: ${backupLabel}`;
  if (data.dealerName) ws.getCell('A3').value = data.dealerName;

  let row = 5;
  const section = (title, width = 5) => {
    for (let c = 1; c <= width; c++) ws.getCell(row, c).value = c === 1 ? title : null;
    styleHeader(ws.getRow(row));
    row += 1;
  };

  const live = data.sales.filter((s) => s.status !== 'CANCELLED');
  const active = data.sales.filter((s) => s.status === 'ACTIVE');
  const thisMonth = monthKey(data.today);
  const validPayments = data.payments.filter((p) => !p.voided && p.sale && p.sale.status !== 'CANCELLED');
  const stock = data.cars.filter((c) => c.status === 'STOCK').length;
  const count = (status) => data.sales.filter((s) => s.status === status).length;

  section("Asosiy ko'rsatkichlar", 2);
  const kpis = [
    ['Mashinalar (jami)', data.cars.length, 'int'], ['Omborda', stock, 'int'], ['Sotilgan', data.cars.length - stock, 'int'],
    ['Faol sotuvlar', count('ACTIVE'), 'int'], ['Yopilgan sotuvlar', count('CLOSED'), 'int'], ['Bekor qilingan sotuvlar', count('CANCELLED'), 'int'],
  ];
  const currencies = currenciesOf(data);
  for (const cur of currencies) {
    const ofCur = (list) => list.filter((s) => s.currency === cur);
    kpis.push(
      [`Jami tushum (${cur})`, sum(ofCur(live), (s) => s.summary.paid), 'money'],
      [`Bu oy tushumi (${cur})`, sum(validPayments.filter((p) => p.currency === cur && monthKey(p.date) === thisMonth), (p) => p.amount), 'money'],
      [`Qarz qoldig'i (${cur})`, sum(ofCur(active), (s) => s.summary.remaining), 'money'],
      [`Muddati o'tgan qarz (${cur})`, sum(ofCur(active), (s) => s.summary.overdue_amount), 'money'],
    );
  }
  for (const [label, value, type] of kpis) {
    ws.getCell(row, 1).value = label;
    const cell = ws.getCell(row, 2);
    cell.value = value;
    cell.numFmt = FORMATS[type];
    cell.font = { bold: true };
    cell.alignment = { horizontal: 'right' };
    if (label.startsWith("Muddati o'tgan") && value > 0) cell.font = { bold: true, color: { argb: COLORS.bad } };
    row += 1;
  }

  row += 1;
  section('Oylik ko‘rsatkichlar', 2 + currencies.length);
  ws.getCell(row, 1).value = 'Oy';
  ws.getCell(row, 2).value = 'Sotuvlar soni';
  currencies.forEach((cur, i) => { ws.getCell(row, 3 + i).value = `Tushum (${cur})`; });
  styleHeader(ws.getRow(row));
  row += 1;
  const firstMonthRow = row;
  for (const key of monthKeys(data)) {
    ws.getCell(row, 1).value = monthLabel(key);
    ws.getCell(row, 2).value = live.filter((s) => monthKey(s.saleDate) === key).length;
    currencies.forEach((cur, i) => {
      const cell = ws.getCell(row, 3 + i);
      cell.value = sum(validPayments.filter((p) => p.currency === cur && monthKey(p.date) === key), (p) => p.amount);
      cell.numFmt = FORMATS.money;
    });
    row += 1;
  }
  if (row > firstMonthRow) {
    currencies.forEach((_, i) => {
      const letter = ws.getColumn(3 + i).letter;
      ws.addConditionalFormatting({
        ref: `${letter}${firstMonthRow}:${letter}${row - 1}`,
        rules: [{ type: 'dataBar', cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: { argb: COLORS.bar }, gradient: false }],
      });
    });
  }

  row += 1;
  section("Eng katta qarzlar (10 ta)", 5);
  ['Mijoz', 'Mashina', 'Valyuta', 'Qoldiq', "Muddati o'tgan"].forEach((title, i) => { ws.getCell(row, i + 1).value = title; });
  styleHeader(ws.getRow(row));
  row += 1;
  const debtors = active.filter((s) => s.summary.remaining > 0).sort((a, b) => b.summary.remaining - a.summary.remaining).slice(0, 10);
  if (!debtors.length) ws.getCell(row, 1).value = "Qarzdor sotuvlar yo'q";
  for (const s of debtors) {
    ws.getCell(row, 1).value = s.salon ? `${s.buyer} (${s.salon})` : s.buyer;
    ws.getCell(row, 2).value = s.car ? s.car.model : '';
    ws.getCell(row, 3).value = s.currency;
    ws.getCell(row, 4).value = s.summary.remaining;
    ws.getCell(row, 5).value = s.summary.overdue_amount;
    ws.getCell(row, 4).numFmt = FORMATS.money;
    ws.getCell(row, 5).numFmt = FORMATS.money;
    if (s.summary.overdue_amount > 0) ws.getCell(row, 5).font = { bold: true, color: { argb: COLORS.bad } };
    row += 1;
  }
}

function addSalonsSheet(wb, data) {
  addTableSheet(wb, {
    name: 'Salonlar',
    tableName: 'Salonlar',
    rows: data.salons,
    columns: [
      { header: 'Salon', value: (x) => x.name },
      { header: 'Mashinalar', type: 'int', total: 'sum', value: (x) => x.cars.length },
      { header: 'Omborda', type: 'int', total: 'sum', value: (x) => x.cars.filter((c) => c.status === 'STOCK').length },
      { header: 'Faol sotuvlar', type: 'int', total: 'sum', value: (x) => x.sales.filter((s) => s.status === 'ACTIVE').length },
      { header: 'Jami tushum', type: 'money', total: 'sum', value: (x) => sum(x.sales.filter((s) => s.status !== 'CANCELLED'), (s) => s.summary.paid) },
      { header: "Qarz qoldig'i", type: 'money', total: 'sum', value: (x) => sum(x.sales.filter((s) => s.status === 'ACTIVE'), (s) => s.summary.remaining) },
      { header: "Muddati o'tgan", type: 'money', total: 'sum', alert: true, value: (x) => sum(x.sales.filter((s) => s.status === 'ACTIVE'), (s) => s.summary.overdue_amount) },
    ],
  });
}

function clientRows(data) {
  const byClient = new Map();
  for (const s of data.sales.filter((x) => x.status !== 'CANCELLED')) {
    const key = `${s.salon ?? ''}|${s.buyer}|${s.phone}|${s.currency}`;
    if (!byClient.has(key)) byClient.set(key, { salon: s.salon, name: s.buyer, phone: s.phone, currency: s.currency, sales: [] });
    byClient.get(key).sales.push(s);
  }
  return [...byClient.values()].map((c) => {
    const active = c.sales.filter((s) => s.status === 'ACTIVE');
    return {
      ...c,
      total: sum(c.sales, (s) => s.summary.total),
      paid: sum(c.sales, (s) => s.summary.paid),
      remaining: sum(active, (s) => s.summary.remaining),
      overdue: sum(active, (s) => s.summary.overdue_amount),
    };
  }).sort((a, b) => b.remaining - a.remaining);
}

export async function buildReportWorkbook(data, backupLabel) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AvtoHisob';
  wb.created = new Date();

  addOverviewSheet(wb, data, backupLabel);
  if (data.multi) addSalonsSheet(wb, data);

  const saleBadges = { 'Bekor qilingan': 'bad', Yopilgan: 'good', Faol: 'info' };
  addTableSheet(wb, {
    name: 'Sotuvlar',
    tableName: 'Sotuvlar',
    salon: data.multi ? (s) => s.salon : null,
    rows: [...data.sales].sort((a, b) => (a.saleDate < b.saleDate ? 1 : -1)),
    columns: [
      { header: 'Sana', type: 'date', value: (s) => toDate(s.saleDate) },
      { header: 'Mijoz', value: (s) => s.buyer },
      { header: 'Telefon', value: (s) => s.phone },
      { header: 'Mashina', value: (s) => s.car?.model ?? '' },
      { header: 'Davlat raqami', value: (s) => s.car?.plate ?? '' },
      { header: 'Turi', value: (s) => SALE_TYPE[s.type] ?? s.type },
      { header: 'Holati', value: (s) => SALE_STATUS[s.status] ?? s.status, badges: saleBadges },
      { header: 'Valyuta', value: (s) => s.currency },
      { header: "Narxi", type: 'money', total: 'sum', value: (s) => s.price },
      { header: "Boshlang'ich to'lov", type: 'money', total: 'sum', value: (s) => s.downPayment },
      { header: 'Muddat (oy)', type: 'int', value: (s) => (s.type === 'PLAN' ? s.months : null) },
      { header: "Jami to'lanishi kerak", type: 'money', total: 'sum', value: (s) => s.summary.total },
      { header: "To'langan", type: 'money', total: 'sum', value: (s) => s.summary.paid },
      { header: "To'langan ulushi", type: 'percent', value: (s) => s.summary.progress },
      { header: 'Qoldiq', type: 'money', total: 'sum', value: (s) => s.summary.remaining },
      { header: "Muddati o'tgan", type: 'money', total: 'sum', alert: true, value: (s) => (s.status === 'ACTIVE' ? s.summary.overdue_amount : 0) },
      { header: "Muddati o'tgan kunlar", type: 'int', alert: true, value: (s) => (s.status === 'ACTIVE' ? s.summary.overdue_days : 0) },
      { header: "Keyingi to'lov sanasi", type: 'date', value: (s) => (s.status === 'ACTIVE' && s.summary.next ? toDate(s.summary.next.due_date) : null) },
      { header: "Keyingi to'lov summasi", type: 'money', value: (s) => (s.status === 'ACTIVE' && s.summary.next ? s.summary.next.left : null) },
      { header: 'Izoh', value: (s) => s.note ?? '' },
    ],
  });

  addTableSheet(wb, {
    name: "To'lovlar",
    tableName: 'Tolovlar',
    salon: data.multi ? (p) => p.salon : null,
    rows: [...data.payments].sort((a, b) => (a.date < b.date ? 1 : -1)),
    columns: [
      { header: 'Sana', type: 'date', value: (p) => toDate(p.date) },
      { header: 'Chek raqami', value: (p) => p.receipt },
      { header: 'Mijoz', value: (p) => p.sale?.buyer ?? '' },
      { header: 'Mashina', value: (p) => p.sale?.car?.model ?? '' },
      { header: 'Turi', value: (p) => PAYMENT_KIND[p.kind] ?? p.kind },
      { header: 'Usul', value: (p) => PAYMENT_METHOD[p.method] ?? p.method },
      { header: 'Summa', type: 'money', total: 'sum', value: (p) => (p.voided ? 0 : p.amount) },
      { header: 'Valyuta', value: (p) => p.currency },
      { header: 'Holati', value: (p) => (p.voided ? 'Bekor qilingan' : "To'langan"), badges: { 'Bekor qilingan': 'bad' } },
      { header: 'Bekor qilingan summa', type: 'money', total: 'sum', value: (p) => (p.voided ? p.amount : 0) },
      { header: 'Izoh', value: (p) => [p.note, p.voidReason && `Bekor sababi: ${p.voidReason}`].filter(Boolean).join(' · ') },
    ],
  });

  const scheduleRows = data.sales
    .filter((s) => s.status === 'ACTIVE')
    .flatMap((s) => s.summary.schedule.map((item) => ({ sale: s, item })));
  addTableSheet(wb, {
    name: "To'lov jadvali",
    tableName: 'Tolov_jadvali',
    salon: data.multi ? ({ sale }) => sale.salon : null,
    rows: scheduleRows,
    columns: [
      { header: 'Mijoz', value: ({ sale }) => sale.buyer },
      { header: 'Mashina', value: ({ sale }) => sale.car?.model ?? '' },
      { header: 'Valyuta', value: ({ sale }) => sale.currency },
      { header: 'Oy raqami', type: 'int', value: ({ item }) => item.number },
      { header: 'Muddati', type: 'date', value: ({ item }) => toDate(item.due_date) },
      { header: 'Summa', type: 'money', total: 'sum', value: ({ item }) => item.amount },
      { header: 'Yopilgan', type: 'money', total: 'sum', value: ({ item }) => item.covered },
      { header: 'Qoldiq', type: 'money', total: 'sum', value: ({ item }) => item.left },
      { header: 'Holati', value: ({ item }) => SCHEDULE_STATE[item.state], badges: { "Muddati o'tgan": 'bad', "To'langan": 'good', Qisman: 'info' } },
    ],
  });

  addTableSheet(wb, {
    name: 'Mijozlar',
    tableName: 'Mijozlar',
    salon: data.multi ? (c) => c.salon : null,
    rows: clientRows(data),
    columns: [
      { header: 'Mijoz', value: (c) => c.name },
      { header: 'Telefon', value: (c) => c.phone },
      { header: 'Valyuta', value: (c) => c.currency },
      { header: 'Sotuvlar soni', type: 'int', total: 'sum', value: (c) => c.sales.length },
      { header: 'Jami', type: 'money', total: 'sum', value: (c) => c.total },
      { header: "To'langan", type: 'money', total: 'sum', value: (c) => c.paid },
      { header: 'Qoldiq', type: 'money', total: 'sum', value: (c) => c.remaining },
      { header: "Muddati o'tgan", type: 'money', total: 'sum', alert: true, value: (c) => c.overdue },
    ],
  });

  addTableSheet(wb, {
    name: 'Mashinalar',
    tableName: 'Mashinalar',
    salon: data.multi ? (c) => c.salon : null,
    rows: [...data.cars].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    columns: [
      { header: 'Model', value: (c) => c.model },
      { header: 'Yil', type: 'int', value: (c) => c.year },
      { header: 'Davlat raqami', value: (c) => c.plate },
      { header: 'Holati', value: (c) => CAR_STATUS[c.status] ?? c.status, badges: { Omborda: 'info', Sotilgan: 'good' } },
      { header: 'Narxi', type: 'money', total: 'sum', value: (c) => c.price },
      { header: 'Sotuvchi', value: (c) => c.seller_name },
      { header: 'Sotuvchi telefoni', value: (c) => c.seller_phone },
      { header: 'Xaridor', value: (c) => c.sale?.buyer ?? '' },
      { header: "Qo'shilgan sana", type: 'date', value: (c) => toDate(c.created_at) },
    ],
  });

  return wb.xlsx.writeBuffer();
}
