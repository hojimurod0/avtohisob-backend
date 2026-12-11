import { describe, it, expect } from 'vitest';
import { SaleSummaryService } from './sale-summary.service.js';
import {
  addMonthsClamped,
  diffInDays,
} from '../helpers/tashkent-date.helper.js';

describe('SaleSummaryService (Unit Tests)', () => {
  const service = new SaleSummaryService();

  describe('6.1. Nasiya hisobi (foizsiz)', () => {
    it('Misol 1 (TZ): price 310 000 000, down 0, months 2', () => {
      const result = service.calculateInstallmentPlan(310000000, 0, 2);

      expect(result.remainder).toBe(310000000);
      expect(result.financed).toBe(310000000);
      expect(result.monthlyPayment).toBe(155000000);
      expect(result.lastPayment).toBe(155000000);
      expect(result.total).toBe(310000000);
    });

    it("Misol 2 (USD): price 10 000 $, down 1 000 $, months 7 (butun dollar bo'yicha toza hisoblash)", () => {
      const result = service.calculateInstallmentPlan(10000, 1000, 7);

      expect(result.remainder).toBe(9000);
      expect(result.financed).toBe(9000);
      expect(result.monthlyPayment).toBe(1285);
      expect(result.lastPayment).toBe(1290);
      expect(result.total).toBe(10000);
      expect(result.monthlyPayment * 6 + result.lastPayment).toBe(9000);
    });

    it("Qisman to'lov: 6 000 $ oylik to'lovdan 3 000 $ berilsa oy yopilmaydi, qolgan 3 000 $ to'langanda to'liq yopiladi", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 6000,
        downPayment: 0,
        months: 1,
        firstDueDate: '2026-11-17',
      };

      // 1) Qisman to'lov (3 000 $)
      const partialPayment = [
        {
          amount: 3000,
          kind: 'installment',
          isVoided: false,
          date: '2026-10-25',
        },
      ];
      const summary1 = service.calculateSaleSummary(
        sale,
        partialPayment,
        '2026-10-25',
      );

      expect(summary1.paid).toBe(3000);
      expect(summary1.remaining).toBe(3000);
      expect(summary1.paid_months).toBe(0); // hali o'sha oylik to'lov yopilmagan!
      expect(summary1.is_closed).toBe(false);
      expect(summary1.schedule[0].state).toBe('partial');
      expect(summary1.schedule[0].covered).toBe(3000);
      expect(summary1.schedule[0].left).toBe(3000);

      // 2) Qolgan qismini to'lash (yana 3 000 $)
      const fullPayments = [
        {
          amount: 3000,
          kind: 'installment',
          isVoided: false,
          date: '2026-10-25',
        },
        {
          amount: 3000,
          kind: 'installment',
          isVoided: false,
          date: '2026-11-05',
        },
      ];
      const summary2 = service.calculateSaleSummary(
        sale,
        fullPayments,
        '2026-11-05',
      );

      expect(summary2.paid).toBe(6000);
      expect(summary2.remaining).toBe(0);
      expect(summary2.paid_months).toBe(1); // to'liq berilgandan keyin yopildi!
      expect(summary2.is_closed).toBe(true);
      expect(summary2.schedule[0].state).toBe('paid');
      expect(summary2.schedule[0].covered).toBe(6000);
      expect(summary2.schedule[0].left).toBe(0);
    });

    it('1 oylik nasiya: price 50 000 000, down 10 000 000, months 1', () => {
      const result = service.calculateInstallmentPlan(50000000, 10000000, 1);

      expect(result.remainder).toBe(40000000);
      expect(result.financed).toBe(40000000);
      expect(result.monthlyPayment).toBe(40000000);
      expect(result.lastPayment).toBe(40000000);
      expect(result.total).toBe(50000000);
    });

    it("Naqd to'lov yoki months <= 0", () => {
      const result = service.calculateInstallmentPlan(200000000, 0, 0);

      expect(result.remainder).toBe(0);
      expect(result.financed).toBe(0);
      expect(result.monthlyPayment).toBe(0);
      expect(result.lastPayment).toBe(0);
      expect(result.total).toBe(200000000);
    });

    it("Financed summa 1000 so'mdan kichik bo'lganda to'g'ri bo'lish", () => {
      const result = service.calculateInstallmentPlan(500, 0, 2);

      expect(result.monthlyPayment).toBe(250);
      expect(result.lastPayment).toBe(250);
      expect(result.total).toBe(500);
    });
  });

  describe("6.2. To'lov jadvali (sanalar va oy oxiriga to'g'rilash)", () => {
    it("Birinchi to'lov sanasi berilmaganda avtomatik sale_date + 1 oy bo'lishi", () => {
      const dates = service.buildScheduleDates('2026-10-17', null, 3);

      expect(dates).toEqual(['2026-11-17', '2026-12-17', '2027-01-17']);
    });

    it("Maxsus birinchi to'lov sanasi berilganda", () => {
      const dates = service.buildScheduleDates('2026-10-17', '2026-11-01', 2);

      expect(dates).toEqual(['2026-11-01', '2026-12-01']);
    });

    it('Oy oxiri clamped: 31-yanvar + 1 oy -> 28-fevral (oddiy yil)', () => {
      const nextMonth = addMonthsClamped('2026-01-31', 1);
      expect(nextMonth).toBe('2026-02-28');

      const schedule = service.buildScheduleDates(
        '2025-12-31',
        '2026-01-31',
        4,
      );
      expect(schedule).toEqual([
        '2026-01-31',
        '2026-02-28',
        '2026-03-31',
        '2026-04-30',
      ]);
    });

    it('Kabisa yili: 31-yanvar + 1 oy -> 29-fevral (2028 yil)', () => {
      const leapFeb = addMonthsClamped('2028-01-31', 1);
      expect(leapFeb).toBe('2028-02-29');
    });

    it('31-mart + 1 oy -> 30-aprel (aprelda 30 kun)', () => {
      const april = addMonthsClamped('2026-03-31', 1);
      expect(april).toBe('2026-04-30');
    });

    it("diffInDays sanalar orasidagi kunlar farqini to'g'ri hisoblashi", () => {
      expect(diffInDays('2026-10-27', '2026-10-17')).toBe(10);
      expect(diffInDays('2026-10-17', '2026-10-17')).toBe(0);
      expect(diffInDays('2026-10-15', '2026-10-17')).toBe(-2);
    });
  });

  describe('6.3. Qarz va holat hisobi (summary & FIFO)', () => {
    it("Naqd sotuv (to'lovsiz va to'lov bilan)", () => {
      const sale = {
        type: 'cash',
        saleDate: '2026-10-17',
        price: 310000000,
        downPayment: 0,
        months: 0,
      };

      // To'lovsiz
      const unpaid = service.calculateSaleSummary(sale, [], '2026-10-17');
      expect(unpaid.total).toBe(310000000);
      expect(unpaid.paid).toBe(0);
      expect(unpaid.remaining).toBe(310000000);
      expect(unpaid.is_closed).toBe(false);
      expect(unpaid.progress).toBe(0);

      // To'liq naqd to'lov
      const paid = service.calculateSaleSummary(
        sale,
        [{ amount: 310000000, kind: 'cash', isVoided: false }],
        '2026-10-17',
      );
      expect(paid.paid).toBe(310000000);
      expect(paid.remaining).toBe(0);
      expect(paid.is_closed).toBe(true);
      expect(paid.progress).toBe(1);
    });

    it("Nasiya 2 oy: hali to'lov qilinmagan va muddati kelmagan (upcoming)", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 310000000,
        downPayment: 0,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      const summary = service.calculateSaleSummary(sale, [], '2026-10-17');

      expect(summary.total).toBe(310000000);
      expect(summary.paid).toBe(0);
      expect(summary.remaining).toBe(310000000);
      expect(summary.is_overdue).toBe(false);
      expect(summary.overdue_amount).toBe(0);
      expect(summary.paid_months).toBe(0);
      expect(summary.schedule).toHaveLength(2);
      expect(summary.schedule[0].state).toBe('upcoming');
      expect(summary.schedule[1].state).toBe('upcoming');
      expect(summary.next?.number).toBe(1);
    });

    it("Nasiya 2 oy: 1-oy to'lovi kechikkan (overdue)", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 310000000,
        downPayment: 0,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      // Bugun 2026-11-27 (1-oy to'lov kunidan 10 kun o'tgan)
      const summary = service.calculateSaleSummary(sale, [], '2026-11-27');

      expect(summary.is_overdue).toBe(true);
      expect(summary.overdue_amount).toBe(155000000);
      expect(summary.overdue_days).toBe(10);
      expect(summary.schedule[0].state).toBe('overdue');
      expect(summary.schedule[1].state).toBe('upcoming');
    });

    it("Nasiya 2 oy: 1-oy to'liq to'langan (FIFO bo'yicha yopilishi)", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 310000000,
        downPayment: 0,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      const payments = [
        {
          amount: 155000000,
          kind: 'installment',
          isVoided: false,
          date: '2026-11-15',
        },
      ];

      const summary = service.calculateSaleSummary(
        sale,
        payments,
        '2026-11-27',
      );

      expect(summary.paid).toBe(155000000);
      expect(summary.remaining).toBe(155000000);
      expect(summary.paid_months).toBe(1);
      expect(summary.schedule[0].state).toBe('paid');
      expect(summary.schedule[0].covered).toBe(155000000);
      expect(summary.schedule[0].left).toBe(0);
      expect(summary.schedule[1].state).toBe('upcoming');
      expect(summary.is_overdue).toBe(false);
      expect(summary.next?.number).toBe(2);
    });

    it("Bekor qilingan to'lovlar (isVoided = true) hisobga kirmasligi kerak", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 310000000,
        downPayment: 0,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      const payments = [
        {
          amount: 155000000,
          kind: 'installment',
          isVoided: true,
          date: '2026-11-15',
        },
      ];

      const summary = service.calculateSaleSummary(
        sale,
        payments,
        '2026-11-27',
      );

      expect(summary.paid).toBe(0);
      expect(summary.remaining).toBe(310000000);
      expect(summary.is_overdue).toBe(true);
    });

    it("Boshlang'ich to'lov kam berilganda (M-2): kamomad 'qisman', kechikkan emas; oylik pul oyni yopadi", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 100000000,
        downPayment: 20000000,
        actualDownPayment: 10000000,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      const initialPayments = [
        { amount: 10000000, kind: 'down', isVoided: false, date: '2026-10-17' },
      ];
      const summary1 = service.calculateSaleSummary(
        sale,
        initialPayments,
        '2026-10-25',
      );
      expect(summary1.overdue_amount).toBe(0);
      expect(summary1.is_overdue).toBe(false);
      expect(summary1.overdue_days).toBe(0);
      expect(summary1.down_payment_left).toBe(10000000);
      expect(summary1.remaining).toBe(90000000);

      const paymentsWithInstallment = [
        { amount: 10000000, kind: 'down', isVoided: false, date: '2026-10-17' },
        {
          amount: 15000000,
          kind: 'installment',
          isVoided: false,
          date: '2026-10-26',
        },
      ];
      const summary2 = service.calculateSaleSummary(
        sale,
        paymentsWithInstallment,
        '2026-10-26',
      );
      expect(summary2.is_overdue).toBe(false);
      expect(summary2.overdue_amount).toBe(0);
      expect(summary2.schedule[0].covered).toBe(15000000);
      expect(summary2.schedule[0].state).toBe('partial');
      expect(summary2.down_payment_left).toBe(10000000);

      // 1-oy muddati o'tdi, to'lanmagan qismi kechikadi — kamomad esa yo'q.
      const summary3 = service.calculateSaleSummary(
        sale,
        paymentsWithInstallment,
        '2026-11-20',
      );
      expect(summary3.overdue_amount).toBe(25000000);
      expect(summary3.overdue_days).toBe(3);
      expect(summary3.remaining).toBe(75000000);
    });

    it("To'liq yopilgan shartnoma (is_closed = true, progress = 1.0)", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 100000000,
        downPayment: 20000000,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      const payments = [
        { amount: 20000000, kind: 'down', isVoided: false },
        { amount: 40000000, kind: 'installment', isVoided: false },
        { amount: 40000000, kind: 'installment', isVoided: false },
      ];

      const summary = service.calculateSaleSummary(
        sale,
        payments,
        '2026-12-20',
      );

      expect(summary.paid).toBe(100000000);
      expect(summary.remaining).toBe(0);
      expect(summary.is_closed).toBe(true);
      expect(summary.progress).toBe(1);
      expect(summary.paid_months).toBe(2);
      expect(summary.next).toBeNull();
    });
  });

  describe("6.4. To'lov taqsimoti preview (previewPaymentAllocation)", () => {
    it("To'lov summasi oylar bo'yicha tartib bilan taqsimlanishi", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 310000000,
        downPayment: 0,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      const allocations = service.previewPaymentAllocation(
        sale,
        [],
        200000000,
        '2026-11-20',
      );

      expect(allocations).toHaveLength(2);
      expect(allocations[0].amount).toBe(155000000);
      expect(allocations[0].is_overdue).toBe(true);
      expect(allocations[0].is_fully_covered).toBe(true);

      expect(allocations[1].amount).toBe(45000000);
      expect(allocations[1].is_overdue).toBe(false);
      expect(allocations[1].is_fully_covered).toBe(false);
    });

    it("Boshlang'ich to'lov qoldig'i (M-2) oylardan keyin taqsimlanadi va kechikkan emas", () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 100000000,
        downPayment: 20000000,
        actualDownPayment: 15000000,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      const initialPayments = [
        { amount: 15000000, kind: 'down', isVoided: false },
      ];

      const small = service.previewPaymentAllocation(
        sale,
        initialPayments,
        10000000,
        '2026-11-10',
      );
      expect(small).toHaveLength(1);
      expect(small[0].label).toBe('1-oy toʻlovi');
      expect(small[0].amount).toBe(10000000);
      expect(small[0].is_overdue).toBe(false);
      expect(small[0].is_fully_covered).toBe(false);

      const all = service.previewPaymentAllocation(
        sale,
        initialPayments,
        85000000,
        '2027-03-01',
      );
      expect(all.map((a) => [a.amount, a.is_overdue])).toEqual([
        [40000000, true],
        [40000000, true],
        [5000000, false],
      ]);
      expect(all[2].label).toContain('Boshlang');
      expect(all[2].is_fully_covered).toBe(true);
    });
  });
});
