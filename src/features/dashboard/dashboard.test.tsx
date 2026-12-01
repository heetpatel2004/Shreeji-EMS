import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import * as authCtx from '@/features/auth/auth-context';
import { DashboardPage } from '@/features/dashboard';
import * as apiRpc from '@/lib/api-rpc';

describe('DashboardPage', () => {
  it('hides Estimated Payroll and Outstanding Advances when salary.view is missing', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['employees.read']),
      hasPerm: (p) => p === 'employees.read',
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({
      as_of_ist: '2026-11-29 16:00',
      period_start: '2026-11-01',
      period_end: '2026-11-29',
      is_estimate: true,
      active_employees: { monthly: 10, daily: 5, total: 15 },
      today_attendance: {
        present: 12,
        half_day: 1,
        absent: 1,
        unmarked: 1,
        completion_pct: 93.3,
      },
      estimated_payroll: null,
      outstanding_advances: null,
      unpaid_finalized_payroll: null,
      upcoming_holidays: [],
      action_inbox: [
        {
          priority: 1,
          type: 'missing_attendance',
          title: 'Attendance for 2026-11-29: 1 unmarked',
          link: '/attendance/daily?date=2026-11-29',
        },
      ],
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
    expect(screen.getByText('Attendance for 2026-11-29: 1 unmarked')).toBeInTheDocument();
    expect(screen.queryByText('Estimated Payroll')).not.toBeInTheDocument();
    expect(screen.queryByText('Outstanding Advances')).not.toBeInTheDocument();
  });
});
