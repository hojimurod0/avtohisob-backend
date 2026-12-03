import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  InstallmentPlanCalculation,
  SaleSummaryService,
} from '../../common/services/sale-summary.service.js';
import { splitEvenly } from '../../common/helpers/format.helper.js';
import type { CreateSaleDto } from './dto/create-sale.dto.js';

/** Nasiya jadvalining bitta qatori (so'rovdan keladigan ko'rinishda). */
export type ScheduleRowInput = {
  due_date: string;
  amount: number;
  paid?: boolean;
};

/** Sotuv so'rovidagi raqamlar: narx, boshlang'ich to'lov va muddat. */
export type SaleTerms = {
  isPlan: boolean;
  price: number;
  downPayment: number;
  months: number;
};

export function readSaleTerms(dto: CreateSaleDto): SaleTerms {
  return {
    isPlan: dto.type === 'plan',
    price: Number(dto.price),
    downPayment: Number(dto.down_payment || 0),
    months: Number(dto.months || 0),
  };
}

/** Nasiya shartlari: boshlang'ich to'lov narxdan kam, muddat 1–120 oy. */
export function assertPlanTerms({
  isPlan,
  price,
  downPayment,
  months,
}: SaleTerms) {
  if (!isPlan) return;

  if (downPayment >= price) {
    throw new BadRequestException({
      code: 'INVALID_DOWN_PAYMENT',
      message: 'Boshlangʻich toʻlov narxdan kam boʻlishi kerak',
    });
  }

  if (months < 1 || months > 120) {
    throw new BadRequestException({
      code: 'INVALID_MONTHS',
      message: 'Nasiya muddati 1 dan 120 oygacha boʻlishi kerak',
    });
  }
}

/** Har bir oy summasi musbat, sanalar esa qat'iy o'sib boruvchi bo'lishi kerak. */
export function assertScheduleRows(
  schedule: Array<{ due_date: string; amount: number }>,
) {
  schedule.forEach((item, i) => {
    if (!item.amount || item.amount <= 0) {
      throw new UnprocessableEntityException({
        code: 'INVALID_SCHEDULE_AMOUNT',
        message: 'Oylik to‘lov summasi musbat bo‘lishi kerak',
      });
    }
    if (i > 0 && item.due_date <= schedule[i - 1].due_date) {
      throw new UnprocessableEntityException({
        code: 'SCHEDULE_DATES_NOT_ASCENDING',
        message: 'To‘lov sanalari ketma-ket o‘sib borishi kerak',
      });
    }
  });
}

export function validateCustomSchedule(
  isPlan: boolean,
  price: number,
  downPayment: number,
  months: number,
  firstDueDateStr: string | null | undefined,
  schedule: ScheduleRowInput[],
) {
  if (!isPlan) {
    throw new UnprocessableEntityException({
      code: 'SCHEDULE_ONLY_FOR_PLAN',
      message: 'Jadval faqat nasiya shartnomasi uchun kiritilishi mumkin',
    });
  }

  if (schedule.length !== months) {
    throw new UnprocessableEntityException({
      code: 'SCHEDULE_LENGTH_MISMATCH',
      message: `Jadvaldagi oylar soni (${schedule.length}) shartnoma muddatiga (${months}) teng bo‘lishi kerak`,
    });
  }

  assertScheduleRows(schedule);

  if (firstDueDateStr && schedule[0]?.due_date !== firstDueDateStr) {
    throw new UnprocessableEntityException({
      code: 'FIRST_DUE_DATE_MISMATCH',
      message:
        'Jadvaldagi birinchi sana birinchi to‘lov sanasiga teng bo‘lishi kerak',
    });
  }

  const expectedFinanced = price - downPayment;
  const actualSum = schedule.reduce(
    (sum, item) => sum + Number(item.amount),
    0,
  );

  if (actualSum !== expectedFinanced) {
    throw new UnprocessableEntityException({
      code: 'SCHEDULE_SUM_MISMATCH',
      message: 'Oylar yig‘indisi qoldiqqa teng bo‘lishi kerak',
    });
  }
}

/**
 * Daftardan ko'chirilgan jadval: summa yozilmagan oylarga qoldiqning taqsimlanmagan qismi teng bo'linadi.
 * Yig'indi qoldiqqa teng bo'lishi shart emas — shartnoma jami = boshlang'ich + oylar yig'indisi.
 * Summasi 0 bo'lib qolgan oylar (qoldiq allaqachon yopilgan) jadvalga kirmaydi.
 */
export function resolveLegacySchedule(
  summaryService: SaleSummaryService,
  saleDate: string,
  firstDueDate: string | undefined,
  months: number,
  financed: number,
  rows: Array<{ due_date: string; amount?: number; paid?: boolean }>,
) {
  const dates = rows.length
    ? rows.map((r) => r.due_date)
    : summaryService.buildScheduleDates(saleDate, firstDueDate, months);
  const amountOf = (i: number) => Number(rows[i]?.amount || 0);
  const filled = dates.reduce((sum, _, i) => sum + amountOf(i), 0);
  const emptyCount = dates.filter((_, i) => amountOf(i) <= 0).length;
  const shares = splitEvenly(Math.max(0, financed - filled), emptyCount);

  return dates
    .map((due_date, i) => ({
      due_date,
      amount: amountOf(i) > 0 ? amountOf(i) : (shares.shift() ?? 0),
      paid: Boolean(rows[i]?.paid),
    }))
    .filter((r) => r.amount > 0);
}

/** Shartnomaga yoziladigan oylik/oxirgi to'lov va moliyalashtirilgan summa. */
export function calculatePlan(
  summaryService: SaleSummaryService,
  { isPlan, price, downPayment, months }: SaleTerms,
  schedule: ScheduleRowInput[] | undefined,
): InstallmentPlanCalculation {
  if (!isPlan) {
    return {
      remainder: 0,
      financed: 0,
      monthlyPayment: 0,
      lastPayment: 0,
      total: price,
    };
  }

  if (schedule && schedule.length > 0) {
    return {
      remainder: price - downPayment,
      financed: price - downPayment,
      monthlyPayment: Number(schedule[0].amount),
      lastPayment: Number(schedule[schedule.length - 1].amount),
      total: price,
    };
  }

  return summaryService.calculateInstallmentPlan(price, downPayment, months);
}

/**
 * 5.2. POST /sales/preview — shartnoma saqlanmasdan oldin to'lov jadvalini ko'rsatish.
 */
export function previewSale(
  summaryService: SaleSummaryService,
  dto: CreateSaleDto,
) {
  const terms = readSaleTerms(dto);
  const { isPlan, price, downPayment, months } = terms;

  assertPlanTerms(terms);

  if (dto.schedule && dto.schedule.length > 0) {
    validateCustomSchedule(
      isPlan,
      price,
      downPayment,
      months,
      dto.first_due_date,
      dto.schedule,
    );

    const customFinanced = price - downPayment;
    const previewSchedule = dto.schedule.map((row, idx) => ({
      number: idx + 1,
      due_date: row.due_date,
      amount: Number(row.amount),
      covered: 0,
      left: Number(row.amount),
      state: 'upcoming',
    }));

    return {
      monthly_payment: Number(dto.schedule[0].amount),
      last_payment: Number(dto.schedule[dto.schedule.length - 1].amount),
      financed: customFinanced,
      total: downPayment + customFinanced,
      schedule: previewSchedule,
    };
  }

  const planCalc = calculatePlan(summaryService, terms, dto.schedule);

  const dates = isPlan
    ? summaryService.buildScheduleDates(
        dto.sale_date,
        dto.first_due_date,
        months,
      )
    : [];

  const schedule = dates.map((due_date, idx) => {
    const num = idx + 1;
    const amount =
      num === months ? planCalc.lastPayment : planCalc.monthlyPayment;

    return {
      number: num,
      due_date,
      amount,
      covered: 0,
      left: amount,
      state: 'upcoming',
    };
  });

  return {
    monthly_payment: planCalc.monthlyPayment,
    last_payment: planCalc.lastPayment,
    financed: planCalc.financed,
    total: planCalc.total,
    schedule,
  };
}
