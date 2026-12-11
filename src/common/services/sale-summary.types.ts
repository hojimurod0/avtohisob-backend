/** Nasiya hisobi natijasi (foizsiz). */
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
  /**
   * Boshlang'ich to'lovdan hali olinmagan qism (M-2). 0 dan katta bo'lsa boshlang'ich "qisman";
   * qoldiqqa (`remaining`) kiradi, lekin kechikkan summa/kunlarga hech qachon kirmaydi.
   */
  down_payment_left: number;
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
