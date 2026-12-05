export type PayrollPeriodStatus = 'open' | 'draft' | 'reviewed' | 'finalized' | 'closed';
export type PayrollItemStatus =
  'draft' | 'reviewed' | 'finalized' | 'partially_paid' | 'paid' | 'reversed';

export interface PayrollPeriodSummary {
  id: string;
  label: string;
  period_start: string;
  period_end: string;
  status: PayrollPeriodStatus;
  calendar_version: number;
  finalized_at: string | null;
  employee_count: number;
  gross_total: string | null;
  recovery_total: string | null;
  net_total: string | null;
  paid_total: string | null;
}

export interface PreflightIssue {
  type: string;
  severity: 'blocking' | 'warning';
  message: string;
  link: string;
}

export interface PreflightCheckResponse {
  period_id: string;
  blocking_count: number;
  warning_count: number;
  issues: PreflightIssue[];
}

export interface PayrollRegisterRow {
  payroll_item_id: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  current_revision: number;
  status: PayrollItemStatus;
  category: 'monthly' | 'daily';
  scheduled_days: number;
  payable_days: string;
  gross: string | null;
  recovery: string | null;
  net: string | null;
  paid_amount: string | null;
  outstanding_amount: string | null;
  warnings: string[];
  blocking_issues: string[];
}

export interface PayrollRegisterResponse {
  period: {
    id: string;
    label: string;
    period_start: string;
    period_end: string;
    status: PayrollPeriodStatus;
    calendar_version: number;
    finalized_at: string | null;
    row_version?: number;
  };
  rows: PayrollRegisterRow[];
  totals: {
    gross: string | null;
    recovery: string | null;
    net: string | null;
    paid_amount: string | null;
    outstanding_amount: string | null;
  };
}

export interface PayrollPreviewResponse {
  id: string;
  current_revision: number;
  status: PayrollItemStatus;
  employee_code: string;
  full_name: string;
  category: 'monthly' | 'daily';
  scheduled_days: number;
  payable_days: string;
  gross: string;
  recovery: string;
  net: string;
  calc_snapshot: {
    rounding: string;
    segments: Array<{
      category: string;
      rate: string;
      seg_start: string;
      seg_end: string;
      payable_days: string;
      segment_gross_exact: string;
    }>;
    days: Array<{
      work_date: string;
      status: string;
      factor: string;
      is_scheduled: boolean;
      on_off_day: boolean;
    }>;
  };
  warnings: string[];
  blocking_issues: string[];
}
