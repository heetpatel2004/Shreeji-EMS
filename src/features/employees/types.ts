export type EmployeeStatus = 'active' | 'inactive' | 'departed';
export type CompensationCategory = 'monthly' | 'daily';

export interface EmployeeListRow {
  id: string;
  employee_code: string;
  full_name: string;
  phone: string;
  email: string;
  village: string;
  photo_path: string | null;
  joining_date: string;
  exit_date: string | null;
  status: EmployeeStatus;
  category: CompensationCategory | null;
  current_rate: string | null;
  row_version: number;
}

export interface EmployeesSearchResponse {
  rows: EmployeeListRow[];
  total: number;
  page: number;
  page_size: number;
}

export interface CompensationSegment {
  id: string;
  category: CompensationCategory;
  monthly_salary: string | null;
  daily_rate: string | null;
  effective_from: string;
  effective_to: string | null;
  reason: string;
}

export interface EmployeeDetailResponse {
  employee: {
    id: string;
    employee_code: string;
    full_name: string;
    phone: string;
    email: string;
    village: string;
    address: string;
    photo_path: string | null;
    joining_date: string;
    exit_date: string | null;
    status: EmployeeStatus;
    created_at: string;
    updated_at: string;
    row_version: number;
  };
  compensation: CompensationSegment[];
  private: {
    emergency_contact: string;
    bank_ref_masked: string;
    id_proof_type: string;
  } | null;
}

export interface EmployeeAttendanceDay {
  work_date: string;
  weekday: number;
  is_scheduled: boolean;
  holiday_name: string | null;
  in_employment: boolean;
  attendance_id: string | null;
  status: 'present' | 'half_day' | 'absent' | 'unmarked';
  day_factor: string;
  on_off_day: boolean;
  override_reason: string | null;
  row_version: number;
}

export interface EmployeeAttendanceMonthResponse {
  employee_id: string;
  month: string;
  period_start: string;
  period_end: string;
  summary: {
    present_count: number;
    half_day_count: number;
    absent_count: number;
    unmarked_scheduled_count: number;
    scheduled_days: number;
    payable_days: string;
  };
  days: EmployeeAttendanceDay[];
}

export interface EmployeeAdvancePlan {
  id: string;
  employee_id: string;
  installment_amount: string;
  effective_from: string;
  reason: string;
  updated_at: string;
}

export interface EmployeePayrollHistoryItem {
  payroll_item_id: string;
  period_id: string;
  period_label: string;
  period_start: string;
  period_end: string;
  period_status: string;
  item_status: string;
  current_revision: number;
  category: CompensationCategory;
  scheduled_days: number;
  payable_days: string;
  gross: string | null;
  recovery: string | null;
  net: string | null;
  paid_amount: string | null;
  outstanding_amount: string | null;
  finalized_at: string | null;
  blocking_issues: string[];
}

export interface EmployeeDocumentItem {
  id: string;
  employee_id: string;
  doc_type: string;
  storage_path: string;
  created_at: string;
}

export interface EmployeeTimelineItem {
  occurred_at: string;
  kind: string;
  summary: string;
  detail: string | null;
}
