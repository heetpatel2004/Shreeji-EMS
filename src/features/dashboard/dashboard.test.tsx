import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authCtx from '@/features/auth/auth-context';
import { DashboardPage } from '@/features/dashboard';
import * as apiRpc from '@/lib/api-rpc';

afterEach(() => {
  vi.restoreAllMocks();
});

const BASE_SUMMARY = {
  as_of_ist: '2026-12-09 12:00',
  period_start: '2026-12-01',
  period_end: '2026-12-09',
  is_estimate: true,
  active_employees: { monthly: 10, daily: 5, total: 15 },
  today_attendance: {
    present: 12,
    half_day: 1,
    absent: 1,
    unmarked: 1,
    completion_pct: 93.3,
  },
  estimated_payroll: '150000.00',
  outstanding_advances: '10000.00',
  unpaid_finalized_payroll: '0.00',
  upcoming_holidays: [],
  action_inbox: [
    {
      priority: 1,
      type: 'missing_attendance',
      title: 'Attendance for 2026-12-09: 1 unmarked',
      link: '/attendance/daily?date=2026-12-09',
    },
  ],
};

const SAMPLE_ANALYTICS = {
  start: '2026-12-01',
  end: '2026-12-09',
  daily_trend: [
    {
      work_date: '2026-12-07',
      is_scheduled: true,
      holiday_name: null,
      eligible_count: 15,
      present_count: 14,
      half_day_count: 0,
      absent_count: 1,
      unmarked_count: 0,
      holiday_override_count: 0,
      payable_days: '14.00',
      attendance_rate_pct: 93.3,
    },
    {
      work_date: '2026-12-08',
      is_scheduled: true,
      holiday_name: null,
      eligible_count: 15,
      present_count: 12,
      half_day_count: 2,
      absent_count: 1,
      unmarked_count: 0,
      holiday_override_count: 0,
      payable_days: '13.00',
      attendance_rate_pct: 86.7,
    },
    {
      work_date: '2026-12-09',
      is_scheduled: true,
      holiday_name: null,
      eligible_count: 15,
      present_count: 13,
      half_day_count: 1,
      absent_count: 0,
      unmarked_count: 1,
      holiday_override_count: 1,
      payable_days: '13.50',
      attendance_rate_pct: 90,
    },
  ],
  summary: {
    scheduled_days: 8,
    present_count: 100,
    half_day_count: 6,
    absent_count: 8,
    unmarked_count: 6,
    holiday_override_count: 2,
    total_payable_days: '103.00',
    overall_attendance_pct: 91.2,
  },
  total_employees_ranked: 2,
  top_employees: [
    {
      employee_id: 'emp-1',
      employee_code: 'EMP-0001',
      full_name: 'Rakesh Thakor',
      category: 'monthly',
      scheduled_days: 8,
      present_count: 8,
      half_day_count: 0,
      absent_count: 0,
      unmarked_count: 0,
      holiday_override_count: 1,
      payable_days: '8.00',
      streak_days: 8,
      attendance_pct: 100,
    },
    {
      employee_id: 'emp-2',
      employee_code: 'EMP-0002',
      full_name: 'Mahesh Solanki',
      category: 'daily',
      scheduled_days: 8,
      present_count: 6,
      half_day_count: 1,
      absent_count: 1,
      unmarked_count: 0,
      holiday_override_count: 0,
      payable_days: '6.50',
      streak_days: 1,
      attendance_pct: 81.3,
    },
  ],
  needs_attention: [
    {
      employee_id: 'emp-2',
      employee_code: 'EMP-0002',
      full_name: 'Mahesh Solanki',
      category: 'daily',
      scheduled_days: 8,
      present_count: 6,
      half_day_count: 1,
      absent_count: 1,
      unmarked_count: 0,
      holiday_override_count: 0,
      payable_days: '6.50',
      streak_days: 1,
      attendance_pct: 81.3,
    },
  ],
};

describe('DashboardPage', () => {
  it('hides Estimated Payroll, Advances, and Attendance Analytics when permissions are missing', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['employees.read']),
      hasPerm: (p) => p === 'employees.read',
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({
      ...BASE_SUMMARY,
      estimated_payroll: null,
      outstanding_advances: null,
      unpaid_finalized_payroll: null,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('15')).toBeInTheDocument();
    });
    expect(screen.getByText('Attendance for 2026-12-09: 1 unmarked')).toBeInTheDocument();
    expect(screen.queryByText('Estimated Payroll')).not.toBeInTheDocument();
    expect(screen.queryByText('Attendance Graphs & Top Performers')).not.toBeInTheDocument();
    expect(rpcSpy).not.toHaveBeenCalledWith('dashboard_attendance_analytics', expect.anything());
  });

  it('renders interactive attendance graphs, timeframe switches, and top employees leaderboard', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['employees.read', 'attendance.read']),
      hasPerm: (p) => p === 'employees.read' || p === 'attendance.read',
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'dashboard_attendance_analytics') {
        return Promise.resolve(SAMPLE_ANALYTICS);
      }
      return Promise.resolve(BASE_SUMMARY);
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Daily Attendance Trend')).toBeInTheDocument();
    });

    // Leaderboard default view shows Top Performers with streak and off-day badges
    expect(screen.getByText('Rakesh Thakor')).toBeInTheDocument();
    expect(screen.getByText('EMP-0001')).toBeInTheDocument();
    expect(screen.getByText('8d streak')).toBeInTheDocument();
    expect(screen.getByText('+1 off-day')).toBeInTheDocument();

    // Interactive chart: click earlier day column updates inspector & Daily Grid deep link
    fireEvent.click(
      screen.getByRole('button', {
        name: /2026-12-08: Present 12, Half day 2, Absent 1, Unmarked 0/i,
      }),
    );
    expect(screen.getByText('Rate: 86.7%')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Daily Grid/i })).toHaveAttribute(
      'href',
      '/attendance/daily?date=2026-12-08',
    );

    // Toggle chart mode from Headcount to Rate %
    fireEvent.click(screen.getByRole('button', { name: 'Rate %' }));
    expect(
      screen.getByRole('img', { name: /Daily attendance rate percentage from 2026-12-01/i }),
    ).toBeInTheDocument();

    // Interactive donut: click Status Breakdown item updates center figure
    expect(screen.getByText('91.2%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Half Day: 6 \(5%\)/i }));
    expect(screen.getByText('5%')).toBeInTheDocument();

    // Leaderboard toggle: switch to Needs Attention
    fireEvent.click(screen.getByRole('button', { name: /Needs Attention \(1\)/i }));
    expect(screen.queryByText('Rakesh Thakor')).not.toBeInTheDocument();
    expect(screen.getByText('Mahesh Solanki')).toBeInTheDocument();

    // Switching timeframe preset calls RPC with updated range (30D option removed)
    expect(screen.queryByRole('button', { name: '30D' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '7D' }));
    await waitFor(() => {
      expect(rpcSpy).toHaveBeenCalledTimes(3);
    });
  });
});
