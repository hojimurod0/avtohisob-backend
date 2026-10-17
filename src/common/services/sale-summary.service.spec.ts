import { describe, it, expect } from 'vitest';
import { SaleSummaryService } from './sale-summary.service.js';

describe('SaleSummaryService', () => {
  const service = new SaleSummaryService();

  describe('6.1 Nasiya hisobi (foizsiz)', () => {
    it('Misol 1: price 310 000 000, down 0, months 2', () => {
      const res = service.calculateInstallmentPlan(310000000, 0, 2);
      expect(res.remainder).toBe(310000000);
      expect(res.financed).toBe(310000000);
      expect(res.monthlyPayment).toBe(155000000);
      expect(res.lastPayment).toBe(155000000);
      expect(res.total).toBe(310000000);
    });

    it('Misol 2: price 100 000 000, down 10 000 000, months 7', () => {
      const res = service.calculateInstallmentPlan(100000000, 10000000, 7);
      expect(res.remainder).toBe(90000000);
      expect(res.financed).toBe(90000000);
      expect(res.monthlyPayment).toBe(12857000);
      expect(res.lastPayment).toBe(12858000);
      expect(res.total).toBe(100000000);
    });
  });

  describe('6.2 Toʻlov jadvali sanalari', () => {
    it('should generate monthly dates with first due date', () => {
      const dates = service.buildScheduleDates('2026-10-17', '2026-11-17', 2);
      expect(dates).toEqual(['2026-11-17', '2026-12-17']);
    });

    it('should handle month-end clipping (Jan 31 + 1 mo = Feb 28)', () => {
      const dates = service.buildScheduleDates('2026-01-31', null, 3);
      expect(dates[0]).toBe('2026-02-28');
      expect(dates[1]).toBe('2026-03-28');
      expect(dates[2]).toBe('2026-04-28');
    });
  });

  describe('6.3 Qarz va holat hisobi (summary)', () => {
    it('should calculate upcoming plan summary with 0 payments', () => {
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
      expect(summary.overdue_amount).toBe(0);
      expect(summary.overdue_days).toBe(0);
      expect(summary.paid_months).toBe(0);
      expect(summary.is_closed).toBe(false);
      expect(summary.is_overdue).toBe(false);
      expect(summary.schedule).toHaveLength(2);
      expect(summary.schedule[0].state).toBe('upcoming');
      expect(summary.schedule[1].state).toBe('upcoming');
      expect(summary.next?.number).toBe(1);
    });

    it('should mark overdue item and calculate overdue days when past due date', () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-08-17',
        price: 150000000,
        downPayment: 30000000,
        actualDownPayment: 30000000,
        months: 12,
        firstDueDate: '2026-09-17',
      };

      // 30M down payment + 2.5M installment on Sept 17
      const payments = [
        { amount: 30000000, kind: 'down', isVoided: false },
        { amount: 2500000, kind: 'installment', isVoided: false },
      ];

      // Evaluation date is Oct 17 -> 1st month (due Sept 17, 10M) had 2.5M paid, 7.5M left overdue
      const summary = service.calculateSaleSummary(sale, payments, '2026-10-17');

      expect(summary.paid).toBe(32500000);
      expect(summary.remaining).toBe(117500000);
      expect(summary.overdue_amount).toBe(7500000);
      expect(summary.overdue_days).toBe(30); // Sept 17 to Oct 17
      expect(summary.is_overdue).toBe(true);
      expect(summary.schedule[0].state).toBe('overdue');
      expect(summary.schedule[0].covered).toBe(2500000);
      expect(summary.schedule[0].left).toBe(7500000);
      expect(summary.schedule[1].state).toBe('upcoming'); // due Oct 17 (today) is upcoming
    });

    it('should close sale when all payments are completed', () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-10-17',
        price: 310000000,
        downPayment: 0,
        months: 2,
        firstDueDate: '2026-11-17',
      };

      const payments = [
        { amount: 155000000, kind: 'installment', isVoided: false },
        { amount: 155000000, kind: 'installment', isVoided: false },
      ];

      const summary = service.calculateSaleSummary(sale, payments, '2026-12-17');
      expect(summary.remaining).toBe(0);
      expect(summary.is_closed).toBe(true);
      expect(summary.paid_months).toBe(2);
      expect(summary.next).toBeNull();
      expect(summary.progress).toBe(1);
    });
  });

  describe('6.4 Toʻlov taqsimoti (preview)', () => {
    it('should correctly preview allocation to overdue month then next month', () => {
      const sale = {
        type: 'plan',
        saleDate: '2026-08-17',
        price: 150000000,
        downPayment: 30000000,
        months: 12,
        firstDueDate: '2026-09-17',
      };

      const payments = [
        { amount: 30000000, kind: 'down', isVoided: false },
        { amount: 2500000, kind: 'installment', isVoided: false },
      ];

      // New payment of 10,000,000 should cover remaining 7,500,000 of month 1, and 2,500,000 of month 2
      const allocation = service.previewPaymentAllocation(sale, payments, 10000000, '2026-10-17');

      expect(allocation).toHaveLength(2);
      expect(allocation[0].label).toContain('Kechikkan 1-oy');
      expect(allocation[0].amount).toBe(7500000);
      expect(allocation[0].is_fully_covered).toBe(true);

      expect(allocation[1].label).toContain('2-oy');
      expect(allocation[1].amount).toBe(2500000);
      expect(allocation[1].is_fully_covered).toBe(false);
    });
  });
});
