import type { Actor } from '../../common/helpers/staff-access.helper.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Payment, Prisma, Sale, SaleSchedule } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  SaleSummaryService,
  type SaleSummary,
} from '../../common/services/sale-summary.service.js';
import {
  addMonthsClamped,
  formatDateString,
  getTashkentToday,
  parseDateString,
} from '../../common/helpers/tashkent-date.helper.js';
import {
  formatMoney,
  formatReceiptNumber,
} from '../../common/helpers/format.helper.js';
import { SalesService } from './sales.service.js';
import {
  assertPlanTerms,
  calculatePlan,
  validateCustomSchedule,
} from './sales-schedule.js';
import type { UpdateSaleDto } from './dto/update-sale.dto.js';

/** Tahrir qulf ostida o'qilgan shartnoma ustida hisoblanadi: to'lovlar va qo'lda kiritilgan jadval bilan. */
export type EditableSale = Sale & {
  payments: Payment[];
  schedules: SaleSchedule[];
};

type ScheduleRow = { due_date: string; amount: number };

/** Boshlang'ich (nasiya) yoki naqd to'lov yozuvi bilan nima qilinadi. */
export type InitialPaymentAction =
  | { type: 'none' }
  | {
      type: 'update';
      paymentId: string;
      amount: number;
      hasContractAmount: boolean;
    }
  | { type: 'create'; kind: 'DOWN' | 'CASH'; amount: number }
  | { type: 'void'; paymentId: string };

export type SaleUpdatePlan = {
  /** Faqat o'zgargan maydonlar: eski va yangi qiymat (audit uchun). Bo'sh — hech narsa o'zgarmadi. */
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  data: Prisma.SaleUpdateInput;
  /** `undefined` — jadvalga tegilmaydi; `[]` — qo'lda kiritilgan jadval o'chadi; qatorlar — almashtiriladi. */
  schedule?: ScheduleRow[];
  initialPayment: InitialPaymentAction;
  /** Yangi shartlar va saqlanib qolgan to'lovlar bo'yicha hisob. */
  summary: SaleSummary;
};

/** Shartnoma shartlarini o'zgartiradigan maydonlar (xaridor ismi va telefonidan tashqari hammasi). */
const TERM_FIELDS = [
  'price',
  'down_payment',
  'actual_down_payment',
  'months',
  'first_due_date',
  'schedule',
] as const;

const BUYER_FIELDS = ['buyer_name', 'buyer_phone'] as const;

const has = (dto: UpdateSaleDto, key: keyof UpdateSaleDto) =>
  dto[key] !== undefined;

const effective = (p: Payment) => Number(p.contractAmount ?? p.amount);

/** Sotuv paytida yozilgan boshlang'ich (DOWN) yoki naqd (CASH) to'lov — eng birinchisi. */
function findInitialPayment(sale: EditableSale, kind: 'DOWN' | 'CASH') {
  return [...sale.payments]
    .filter((p) => !p.isVoided && String(p.kind).toUpperCase() === kind)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
}

function initialPaid(sale: EditableSale, kind: 'DOWN' | 'CASH') {
  const p = findInitialPayment(sale, kind);
  return p ? effective(p) : 0;
}

function sameValue(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function assertEditable(sale: EditableSale, dto: UpdateSaleDto) {
  if (String(sale.status).toUpperCase() === 'CANCELLED') {
    throw new ConflictException({
      code: 'SALE_CANCELLED',
      message: 'Bekor qilingan sotuvni tahrirlab boʻlmaydi',
    });
  }
  if (![...TERM_FIELDS, ...BUYER_FIELDS].some((k) => has(dto, k))) {
    throw new BadRequestException({
      code: 'NOTHING_TO_UPDATE',
      message: 'Oʻzgartirish uchun kamida bitta maydon yuboring',
    });
  }
  const isPlan = String(sale.type).toUpperCase() === 'PLAN';
  if (!isPlan && TERM_FIELDS.some((k) => k !== 'price' && has(dto, k))) {
    throw new UnprocessableEntityException({
      code: 'CASH_SALE_TERMS',
      message: 'Naqd sotuvda faqat narx va xaridor maʼlumotlari oʻzgartiriladi',
    });
  }
}

/** Yangi birinchi to'lov sanasi: sotuv kunidan keyin va 3 oy ichida (veb va mobil formalardagi qoida). */
function assertFirstDue(firstDue: string, saleDate: string) {
  if (firstDue <= saleDate) {
    throw new UnprocessableEntityException({
      code: 'FIRST_DUE_DATE_BEFORE_SALE',
      message: 'Birinchi toʻlov sanasi sotuv kunidan keyin boʻlishi kerak',
    });
  }
  if (firstDue > addMonthsClamped(saleDate, 3)) {
    throw new UnprocessableEntityException({
      code: 'FIRST_DUE_DATE_TOO_FAR',
      message: 'Birinchi toʻlov sanasi sotuv kunidan 3 oy ichida boʻlishi kerak',
    });
  }
}

/**
 * Tahrirni hisoblaydi, lekin hech narsa yozmaydi (sof funksiya — alohida sinaladi).
 * Oylik to'lovlar saqlanadi; boshlang'ich (yoki naqd) to'lov yozuvi tuzatilgan summaga tenglashtiriladi —
 * u shartnoma shartining o'zi. Yangi jami allaqachon to'langanidan kam bo'lsa — rad etiladi.
 */
export function planSaleUpdate(
  summaryService: SaleSummaryService,
  sale: EditableSale,
  dto: UpdateSaleDto,
  today: string,
): SaleUpdatePlan {
  assertEditable(sale, dto);

  const isPlan = String(sale.type).toUpperCase() === 'PLAN';
  const touchesTerms = TERM_FIELDS.some((k) => has(dto, k));
  const saleDate = formatDateString(sale.saleDate);

  const buyerName = has(dto, 'buyer_name')
    ? String(dto.buyer_name).trim()
    : sale.buyerName;
  if (buyerName.length < 2) {
    throw new BadRequestException({
      code: 'INVALID_BUYER_NAME',
      message: 'Xaridor ismi 2 dan 80 gacha belgidan iborat boʻlishi kerak',
    });
  }
  const buyerPhone = has(dto, 'buyer_phone')
    ? String(dto.buyer_phone).trim()
    : sale.buyerPhone;

  // Hozirgi shartlar.
  const cur = {
    price: Number(sale.price),
    down: Number(sale.downPayment),
    actualDown:
      sale.actualDownPayment === null ? null : Number(sale.actualDownPayment),
    months: sale.months,
    firstDue: sale.firstDueDate ? formatDateString(sale.firstDueDate) : null,
    rows: sale.schedules
      .slice()
      .sort((a, b) => a.number - b.number)
      .map((r) => ({
        due_date: formatDateString(r.dueDate),
        amount: Number(r.amount),
      })),
  };

  // Yangi shartlar: yuborilmagani o'zgarmaydi.
  const price = dto.price ?? cur.price;
  const down = isPlan ? (dto.down_payment ?? cur.down) : 0;
  const actualDown = !isPlan
    ? null
    : dto.actual_down_payment !== undefined
      ? dto.actual_down_payment
      : cur.actualDown;
  const rows: ScheduleRow[] = has(dto, 'schedule')
    ? (dto.schedule ?? []).map((r) => ({
        due_date: r.due_date,
        amount: Number(r.amount),
      }))
    : cur.rows;
  const months = !isPlan
    ? cur.months
    : (dto.months ??
      (has(dto, 'schedule') && rows.length > 0 ? rows.length : cur.months));
  const firstDue = !isPlan
    ? cur.firstDue
    : rows.length > 0
      ? (dto.first_due_date ?? rows[0].due_date)
      : (dto.first_due_date ?? cur.firstDue);

  if (touchesTerms && isPlan) {
    assertPlanTerms({ isPlan, price, downPayment: down, months });
    if (actualDown !== null && actualDown > down) {
      throw new UnprocessableEntityException({
        code: 'ACTUAL_DOWN_EXCEEDS_DOWN',
        message:
          'Amalda olingan boshlangʻich toʻlov kelishilganidan koʻp boʻlishi mumkin emas',
      });
    }
    if (firstDue && firstDue !== cur.firstDue) {
      assertFirstDue(firstDue, saleDate);
    }
    if (rows.length > 0) {
      validateCustomSchedule(isPlan, price, down, months, firstDue, rows);
    }
  }

  const planCalc = calculatePlan(
    summaryService,
    { isPlan, price, downPayment: down, months },
    rows.length > 0 ? rows : undefined,
  );

  // Boshlang'ich / naqd to'lov yozuvi: faqat uning summasi tuzatilganda.
  let initialPayment: InitialPaymentAction = { type: 'none' };
  const kind = isPlan ? 'DOWN' : 'CASH';
  const syncInitial = isPlan
    ? has(dto, 'down_payment') || has(dto, 'actual_down_payment')
    : has(dto, 'price');
  if (syncInitial) {
    const target = isPlan ? (actualDown ?? down) : price;
    const existing = findInitialPayment(sale, kind);
    if (existing && target === 0) {
      initialPayment = { type: 'void', paymentId: existing.id };
    } else if (existing && effective(existing) !== target) {
      initialPayment = {
        type: 'update',
        paymentId: existing.id,
        amount: target,
        hasContractAmount: existing.contractAmount !== null,
      };
    } else if (!existing && target > 0) {
      initialPayment = { type: 'create', kind, amount: target };
    }
  }

  // To'lovlar saqlanadi (boshlang'ich yozuvi tuzatilgan holda), jadval va qoldiq yangi shartlardan.
  const payments = sale.payments
    .filter(
      (p) => !(initialPayment.type === 'void' && p.id === initialPayment.paymentId),
    )
    .map((p) =>
      initialPayment.type === 'update' && p.id === initialPayment.paymentId
        ? { ...p, amount: BigInt(initialPayment.amount), contractAmount: null }
        : p,
    );
  if (initialPayment.type === 'create') {
    payments.push({
      amount: BigInt(initialPayment.amount),
      kind: initialPayment.kind,
      contractAmount: null,
      isVoided: false,
    } as Payment);
  }

  const summary = summaryService.calculateSaleSummary(
    {
      type: sale.type,
      saleDate,
      price,
      downPayment: down,
      actualDownPayment: actualDown,
      months,
      firstDueDate: firstDue,
      schedules: rows.map((r, i) => ({
        number: i + 1,
        dueDate: r.due_date,
        amount: r.amount,
      })),
    },
    payments,
    today,
  );

  if (summary.paid > summary.total) {
    throw new UnprocessableEntityException({
      code: 'TOTAL_BELOW_PAID',
      message: `Yangi shartnoma summasi (${formatMoney(summary.total)}) allaqachon toʻlangan summadan (${formatMoney(summary.paid)}) kam boʻlishi mumkin emas`,
    });
  }

  const status = summary.remaining === 0 ? 'CLOSED' : 'ACTIVE';

  const oldValues: Record<string, unknown> = {
    buyer_name: sale.buyerName,
    buyer_phone: sale.buyerPhone,
    price: cur.price,
    down_payment: cur.down,
    actual_down_payment: cur.actualDown,
    months: cur.months,
    first_due_date: cur.firstDue,
    schedule: cur.rows,
    monthly_payment: Number(sale.monthlyPayment),
    last_payment: Number(sale.lastPayment),
    financed: Number(sale.financed),
    initial_payment: initialPaid(sale, kind),
    status: String(sale.status).toUpperCase(),
  };
  const newValues: Record<string, unknown> = {
    buyer_name: buyerName,
    buyer_phone: buyerPhone,
    ...(touchesTerms
      ? {
          price,
          down_payment: isPlan ? down : cur.down,
          actual_down_payment: isPlan ? actualDown : cur.actualDown,
          months,
          first_due_date: firstDue,
          schedule: rows,
          monthly_payment: planCalc.monthlyPayment,
          last_payment: planCalc.lastPayment,
          financed: planCalc.financed,
        }
      : {}),
    initial_payment:
      initialPayment.type === 'none'
        ? oldValues.initial_payment
        : initialPayment.type === 'void'
          ? 0
          : initialPayment.amount,
    status,
  };

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const key of Object.keys(newValues)) {
    if (!sameValue(oldValues[key], newValues[key])) {
      before[key] = oldValues[key];
      after[key] = newValues[key];
    }
  }

  const data: Prisma.SaleUpdateInput = { buyerName, buyerPhone, status };
  if (touchesTerms) {
    Object.assign(data, {
      price: BigInt(price),
      ...(isPlan
        ? {
            downPayment: BigInt(down),
            actualDownPayment: actualDown === null ? null : BigInt(actualDown),
            months,
            firstDueDate: firstDue ? parseDateString(firstDue) : null,
          }
        : {}),
      monthlyPayment: BigInt(planCalc.monthlyPayment),
      lastPayment: BigInt(planCalc.lastPayment),
      financed: BigInt(planCalc.financed),
    });
  }

  return {
    before,
    after,
    data,
    schedule: has(dto, 'schedule') && 'schedule' in after ? rows : undefined,
    initialPayment,
    summary,
  };
}

/** Tahrir uchun vositalar (SaleUpdateService beradi). */
export type UpdateSaleContext = {
  prisma: PrismaService;
  summaryService: SaleSummaryService;
  getSaleById: SalesService['getSaleById'];
  /** Kim tahrirladi (audit uchun). */
  actor?: Actor;
};

/**
 * PATCH /sales/:id — shartnomani tuzatish (faqat egasi).
 * To'lov qabul qilish bilan bir xil qator qulfi: bir vaqtda kelgan to'lov eski qoldiqni ko'rib qolmaydi.
 */
export async function updateSale(
  ctx: UpdateSaleContext,
  dealershipId: string,
  id: string,
  dto: UpdateSaleDto,
) {
  const found = await ctx.prisma.sale.findFirst({
    where: { id, dealershipId },
    select: { id: true },
  });
  if (!found) {
    throw new NotFoundException({
      code: 'SALE_NOT_FOUND',
      message: 'Maʼlumot topilmadi',
    });
  }

  const today = getTashkentToday();

  await ctx.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "sales" WHERE id = ${id} FOR UPDATE`;

    const locked = await tx.sale.findUniqueOrThrow({
      where: { id },
      include: { payments: true, schedules: { orderBy: { number: 'asc' } } },
    });
    const plan = planSaleUpdate(ctx.summaryService, locked, dto, today);
    if (Object.keys(plan.after).length === 0) return;

    await tx.sale.update({ where: { id }, data: plan.data });

    if (plan.schedule !== undefined) {
      await tx.saleSchedule.deleteMany({ where: { saleId: id } });
      if (plan.schedule.length > 0) {
        await tx.saleSchedule.createMany({
          data: plan.schedule.map((row, idx) => ({
            saleId: id,
            number: idx + 1,
            dueDate: parseDateString(row.due_date),
            amount: BigInt(row.amount),
          })),
        });
      }
    }

    const action = plan.initialPayment;
    if (action.type === 'update') {
      await tx.payment.update({
        where: { id: action.paymentId },
        data: {
          amount: BigInt(action.amount),
          ...(action.hasContractAmount
            ? { contractAmount: BigInt(action.amount) }
            : {}),
        },
      });
    } else if (action.type === 'void') {
      await tx.payment.updateMany({
        where: { id: action.paymentId, isVoided: false },
        data: {
          isVoided: true,
          voidReason: 'Shartnoma tahrirlandi: boshlangʻich toʻlov 0',
          voidedAt: new Date(),
        },
      });
    } else if (action.type === 'create') {
      const dealership = await tx.dealership.update({
        where: { id: dealershipId },
        data: { receiptCounter: { increment: 1 } },
      });
      await tx.payment.create({
        data: {
          dealershipId,
          saleId: id,
          date: locked.saleDate,
          amount: BigInt(action.amount),
          kind: action.kind,
          method: 'CASH',
          note: 'Shartnoma tahrirlandi',
          receiptNumber: formatReceiptNumber(dealership.receiptCounter),
          createdByUserId: ctx.actor?.userId ?? null,
          createdByName: ctx.actor?.name ?? null,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        dealershipId,
        action: 'sale.update',
        entity: 'sale',
        entityId: id,
        payload: {
          before: plan.before,
          after: plan.after,
          by: ctx.actor?.name ?? null,
          by_user_id: ctx.actor?.userId ?? null,
        } as Prisma.InputJsonObject,
      },
    });
  });

  return ctx.getSaleById(dealershipId, id);
}

/** Shartnomani tahrirlash: `SalesService` ga tegmasdan alohida provayder (SalesModule da). */
@Injectable()
export class SaleUpdateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
    private readonly sales: SalesService,
  ) {}

  async updateSale(
    dealershipId: string,
    id: string,
    dto: UpdateSaleDto,
    actor?: Actor,
  ) {
    return updateSale(
      {
        prisma: this.prisma,
        summaryService: this.summaryService,
        getSaleById: this.sales.getSaleById.bind(this.sales),
        actor,
      },
      dealershipId,
      id,
      dto,
    );
  }
}
