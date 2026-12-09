export type AnalyticsRangePreset = '7d' | '14d' | 'mtd' | '30d';

export interface DashboardSummaryResponse {
  as_of_ist: string;
  period_start: string;
  period_end: string;
  is_estimate: boolean;
  active_employees: { monthly: number; daily: number; total: number };
  today_attendance: {
    present: number;
    half_day: number;
    absent: number;
    unmarked: number;
    completion_pct: number;
  };
  estimated_payroll: string | null;
  outstanding_advances: string | null;
  unpaid_finalized_payroll: string | null;
  upcoming_holidays: Array<{ holiday_date: string; name: string; kind: string }>;
  action_inbox: Array<{ priority: number; type: string; title: string; link: string }>;
}

export interface DailyAttendancePoint {
  work_date: string;
  is_scheduled: boolean;
  holiday_name: string | null;
  eligible_count: number;
  present_count: number;
  half_day_count: number;
  absent_count: number;
  unmarked_count: number;
  holiday_override_count: number;
  payable_days: string;
  attendance_rate_pct: number | null;
}

export interface AttendanceAnalyticsSummary {
  scheduled_days: number;
  present_count: number;
  half_day_count: number;
  absent_count: number;
  unmarked_count: number;
  holiday_override_count: number;
  total_payable_days: string;
  overall_attendance_pct: number;
}

export interface EmployeeAttendanceRank {
  employee_id: string;
  employee_code: string;
  full_name: string;
  category: string;
  scheduled_days: number;
  present_count: number;
  half_day_count: number;
  absent_count: number;
  unmarked_count: number;
  holiday_override_count: number;
  payable_days: string;
  streak_days: number;
  attendance_pct: number;
}

export interface DashboardAttendanceAnalyticsResponse {
  start: string;
  end: string;
  daily_trend: DailyAttendancePoint[];
  summary: AttendanceAnalyticsSummary;
  total_employees_ranked: number;
  top_employees: EmployeeAttendanceRank[];
  needs_attention: EmployeeAttendanceRank[];
}
