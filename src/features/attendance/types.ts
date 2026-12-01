export type AttendanceMarkStatus = 'present' | 'absent' | 'half_day';

export interface AttendanceGridRow {
  employee_id: string;
  employee_code: string;
  full_name: string;
  category: 'monthly' | 'daily' | null;
  attendance_id: string | null;
  status: AttendanceMarkStatus | 'unmarked' | null;
  missing: boolean;
  on_off_day: boolean;
  override_reason: string | null;
  row_version: number;
  updated_at: string | null;
}

export interface AttendanceGridResponse {
  work_date: string;
  is_scheduled: boolean;
  holiday_name: string | null;
  rows: AttendanceGridRow[];
}

export interface AttendanceSummaryEmployeeRow {
  employee_id: string;
  employee_code: string;
  full_name: string;
  category: 'monthly' | 'daily' | null;
  present_count: number;
  half_day_count: number;
  absent_count: number;
  missing_count: number;
  holiday_override_count: number;
  payable_days: string;
}

export interface AttendanceSummaryResponse {
  start: string;
  end: string;
  scheduled_days: number;
  rows: AttendanceSummaryEmployeeRow[];
  totals: {
    present_count: number;
    half_day_count: number;
    absent_count: number;
    missing_count: number;
    holiday_override_count: number;
    payable_days: string;
  };
}
