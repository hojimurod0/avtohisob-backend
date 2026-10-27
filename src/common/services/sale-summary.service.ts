import { Injectable } from '@nestjs/common';
import {
  addMonthsClamped,
  diffInDays,
  formatDateString,
  getTashkentToday,
  isDateOverdue,
} from '../helpers/tashkent-date.helper.js';

export interface InstallmentPlanCalculation {
  remainder: number;
  financed: number;
  monthlyPayment: number;
  lastPayment: number;
  total: number;
}

export interface ScheduleItem {
  number: number;
  due_date: string;
  amount: number;
  covered: number;
  left: number;
  state: 'paid' | 'partial' | 'overdue' | 'upcoming';
}

export interface SaleSummary {
  total: number;
  paid: number;
  remaining: number;
  overdue_amount: number;
  overdue_days: number;
  paid_months: number;
  is_closed: boolean;
  is_overdue: boolean;
  progress: number;
  next: ScheduleItem | null;
  schedule: ScheduleItem[];
}

export interface PaymentAllocationItem {
  label: string;
  amount: number;
  is_overdue: boolean;
  is_fully_covered: boolean;
}

export interface CustomScheduleItem {
  number?: number;
  due_date?: string | Date;
  dueDate?: string | Date;
  amount: number | bigint;
}

export interface MinimalSaleInput {
  type: string;
  saleDate: Date | string;
  price: number | bigint;
  downPayment: number | bigint;
  actualDownPayment?: number | bigint | null;
  months: number;
  firstDueDate?: Date | string | null;
  monthlyPayment?: number | bigint;
  lastPayment?: number | bigint;
  financed?: number | bigint;
  schedules?: CustomScheduleItem[] | null;
  schedule?: CustomScheduleItem[] | null;
}

export interface MinimalPaymentInput {
  amount: number | bigint;
  kind: string;
  contractAmount?: number | bigint | null;
  isVoided?: boolean;
  date?: Date | string;
}

@Injectable()
export class SaleSummaryService {
  /**
   * 6.1. Nasiya hisobi (foizsiz)
   */
  calculateInstallmentPlan(
    price: number,
    downPayment: number,
    months: number,
    customSchedules?: CustomScheduleItem[] | null,
  ): InstallmentPlanCalculation {
    if (customSchedules && customSchedules.length > 0) {
      const financed = customSchedules.reduce(
        (s, it) => s + Number(it.amount),
        0,
      );
      const monthlyPayment = Number(customSchedules[0].amount);
      const lastPayment = Number(
        customSchedules[customSchedules.length - 1].amount,
      );
      const total = downPayment + financed;
      return {
        remainder: financed,
        financed,
        monthlyPayment,
        lastPayment,
        total,
      };
    }

    const remainder = Math.max(0, price - downPayment);
    const financed = remainder;

    if (months <= 0) {
      return {
        remainder: 0,
        financed: 0,
        monthlyPayment: 0,
        lastPayment: 0,
        total: price,
      };
    }

    const monthly = Math.floor(financed / months);

    const last = financed - monthly * (months - 1);
    const total = downPayment + financed;

    return {
      remainder,
      financed,
      monthlyPayment: monthly,
      lastPayment: last,
      total,
    };
  }

  /**
   * 6.2. To'lov jadvali sanalarini tuzish
   */
  buildScheduleDates(
    saleDateStr: string,
    firstDueDateStr: string | null | undefined,
    months: number,
  ): string[] {
    const dates: string[] = [];
    if (months <= 0) return dates;

    const firstDue = firstDueDateStr
      ? formatDateString(firstDueDateStr)
      : addMonthsClamped(saleDateStr, 1);

    for (let n = 1; n <= months; n++) {
      const dueDate = addMonthsClamped(firstDue, n - 1);
      dates.push(dueDate);
    }

    return dates;
  }

  /**
   * 6.3. Qarz va holat hisobi (summary)
   */
  calculateSaleSummary(
    sale: MinimalSaleInput,
    payments: MinimalPaymentInput[] = [],
    customToday?: string,
  ): SaleSummary {
    const today = customToday || getTashkentToday();
    const isPlan = String(sale.type).toLowerCase() === 'plan';

    const price = Number(sale.price);
    const downPayment = Number(sale.downPayment);
    const actualDownPayment =
      sale.actualDownPayment !== null && sale.actualDownPayment !== undefined
        ? Number(sale.actualDownPayment)
        : null;
    const months = Number(sale.months || 0);

    const customSchedules =
      Array.isArray((sale as any).schedules) &&
      (sale as any).schedules.length > 0
        ? (sale as any).schedules
        : Array.isArray((sale as any).schedule) &&
            (sale as any).schedule.length > 0
          ? (sale as any).schedule
          : null;

    let financed = 0;
    let monthlyPayment = 0;
    let lastPayment = 0;
    let total = price;
    let effectiveMonths = months;

    if (isPlan) {
      if (customSchedules) {
        effectiveMonths = customSchedules.length;
        financed = customSchedules.reduce(
          (sum: number, it: any) => sum + Number(it.amount),
          0,
        );
        monthlyPayment = Number(customSchedules[0].amount);
        lastPayment = Number(
          customSchedules[customSchedules.length - 1].amount,
        );
        total = downPayment + financed;
      } else {
        const planCalc = this.calculateInstallmentPlan(
          price,
          downPayment,
          months,
        );
        financed = planCalc.financed;
        monthlyPayment = planCalc.monthlyPayment;
        lastPayment = planCalc.lastPayment;
        total = downPayment + financed;
      }
    }

    // Filter active (non-voided) payments
    const activePayments = payments.filter((p) => !p.isVoided);

    let downPaid = 0;
    let installmentPaid = 0;
    let cashPaid = 0;

    for (const p of activePayments) {
      const amt = Number(p.contractAmount ?? p.amount);
      const kind = String(p.kind).toLowerCase();

      if (kind === 'down') {
        downPaid += amt;
      } else if (kind === 'installment') {
        installmentPaid += amt;
      } else if (kind === 'cash') {
        cashPaid += amt;
      }
    }

    const paid = downPaid + installmentPaid + cashPaid;
    const remaining = Math.max(0, total - paid);

    let overdueAmount = 0;
    let firstOverdue: string | null = null;

    const saleDateStr = formatDateString(sale.saleDate);

    // Shortfall calculation
    const shortfall =
      isPlan && actualDownPayment !== null
        ? Math.max(0, downPayment - actualDownPayment)
        : 0;

    const extraDownPaid =
      actualDownPayment !== null
        ? Math.max(0, downPaid - actualDownPayment)
        : 0;

    const leftShortfall = Math.max(0, shortfall - extraDownPaid);
    const fromInstallment = Math.min(installmentPaid, leftShortfall);
    let credit = installmentPaid - fromInstallment;
    const unpaidShortfall = leftShortfall - fromInstallment;

    if (unpaidShortfall > 0 && today > saleDateStr) {
      overdueAmount += unpaidShortfall;
      firstOverdue = saleDateStr;
    }

    const schedule: ScheduleItem[] = [];
    const dueDates = isPlan
      ? customSchedules
        ? customSchedules.map((it: any) =>
            formatDateString(it.dueDate || it.due_date),
          )
        : this.buildScheduleDates(
            saleDateStr,
            sale.firstDueDate ? formatDateString(sale.firstDueDate) : null,
            effectiveMonths,
          )
      : [];

    let nextItem: ScheduleItem | null = null;
    let paidMonthsCount = 0;

    for (let n = 1; n <= effectiveMonths; n++) {
      const amountN = customSchedules
        ? Number(customSchedules[n - 1].amount)
        : n === effectiveMonths
          ? lastPayment
          : monthlyPayment;
      const dueDate = dueDates[n - 1];

      const covered = Math.min(amountN, credit);
      credit -= covered;
      const left = Math.max(0, amountN - covered);

      let state: ScheduleItem['state'];
      if (covered >= amountN) {
        state = 'paid';
        paidMonthsCount++;
      } else if (isDateOverdue(dueDate, today)) {
        state = 'overdue';
      } else if (covered > 0) {
        state = 'partial';
      } else {
        state = 'upcoming';
      }

      if (state === 'overdue') {
        overdueAmount += left;
        if (!firstOverdue) {
          firstOverdue = dueDate;
        }
      }

      const item: ScheduleItem = {
        number: n,
        due_date: dueDate,
        amount: amountN,
        covered,
        left,
        state,
      };

      schedule.push(item);

      if (state !== 'paid' && !nextItem) {
        nextItem = item;
      }
    }

    const overdueDays = firstOverdue
      ? Math.max(0, diffInDays(today, firstOverdue))
      : 0;
    const isClosed = remaining === 0;
    const isOverdue = overdueAmount > 0;
    const progress = total === 0 ? 1 : Number((paid / total).toFixed(4));

    return {
      total,
      paid,
      remaining,
      overdue_amount: overdueAmount,
      overdue_days: overdueDays,
      paid_months: paidMonthsCount,
      is_closed: isClosed,
      is_overdue: isOverdue,
      progress,
      next: nextItem,
      schedule,
    };
  }

  /**
   * 6.4. To'lov taqsimoti (preview)
   */
  previewPaymentAllocation(
    sale: MinimalSaleInput,
    payments: MinimalPaymentInput[],
    newAmount: number,
    customToday?: string,
  ): PaymentAllocationItem[] {
    const today = customToday || getTashkentToday();
    const currentSummary = this.calculateSaleSummary(sale, payments, today);

    let amountToAllocate = newAmount;
    const allocations: PaymentAllocationItem[] = [];

    // 1. Check if there is an unpaid down payment shortfall
    const isPlan = String(sale.type).toLowerCase() === 'plan';
    const downPayment = Number(sale.downPayment);
    const actualDownPayment =
      sale.actualDownPayment !== null && sale.actualDownPayment !== undefined
        ? Number(sale.actualDownPayment)
        : null;

    if (isPlan && actualDownPayment !== null) {
      const activePayments = payments.filter((p) => !p.isVoided);
      let downPaid = 0;
      let installmentPaid = 0;
      for (const p of activePayments) {
        const amt = Number(p.contractAmount ?? p.amount);
        if (String(p.kind).toLowerCase() === 'down') downPaid += amt;
        if (String(p.kind).toLowerCase() === 'installment')
          installmentPaid += amt;
      }

      const shortfall = Math.max(0, downPayment - actualDownPayment);
      const extraDownPaid = Math.max(0, downPaid - actualDownPayment);
      const leftShortfall = Math.max(0, shortfall - extraDownPaid);
      const fromInstallment = Math.min(installmentPaid, leftShortfall);
      const unpaidShortfall = leftShortfall - fromInstallment;

      if (unpaidShortfall > 0 && amountToAllocate > 0) {
        const allocated = Math.min(amountToAllocate, unpaidShortfall);
        amountToAllocate -= allocated;
        allocations.push({
          label: 'Boshlangʻich toʻlov qoldigʻi',
          amount: allocated,
          is_overdue: today > formatDateString(sale.saleDate),
          is_fully_covered: allocated >= unpaidShortfall,
        });
      }
    }

    // 2. Allocate to schedule items with left > 0
    for (const item of currentSummary.schedule) {
      if (item.left > 0 && amountToAllocate > 0) {
        const allocated = Math.min(amountToAllocate, item.left);
        amountToAllocate -= allocated;
        const isOverdue = isDateOverdue(item.due_date, today);
        const label = isOverdue
          ? `Kechikkan ${item.number}-oy toʻlovi`
          : `${item.number}-oy toʻlovi`;

        allocations.push({
          label,
          amount: allocated,
          is_overdue: isOverdue,
          is_fully_covered: allocated >= item.left,
        });
      }
    }

    return allocations;
  }
}
