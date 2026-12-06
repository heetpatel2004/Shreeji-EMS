import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import * as authCtx from '@/features/auth/auth-context';
import { ReportsPage } from '@/features/reports';
import * as apiRpc from '@/lib/api-rpc';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ReportsPage', () => {
  it('hides employee_id, orders Attendance Summary columns 1-9, and applies renamed headers', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['attendance.read', 'export.run']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'report_run') {
        return Promise.resolve({
          report: 'attendance_consolidated',
          generated_at_ist: '2026-12-06 10:30:00',
          rows: [
            {
              employee_id: 'uuid-secret-1234',
              absent_count: 1,
              present_count: 3,
              half_day_count: 2,
              missing_count: 0,
              holiday_override_count: 1,
              payable_days: '4.00',
              full_name: 'Rakesh Thakor',
              employee_code: 'EMP-0001',
              category: 'monthly',
            },
          ],
          totals: {
            payable_days: '4.00',
            present_count: 3,
            absent_count: 1,
            half_day_count: 2,
            missing_count: 0,
            holiday_override_count: 1,
          },
        });
      }
      return Promise.resolve([]);
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <ReportsPage />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Rakesh Thakor')).toBeInTheDocument();
    });

    expect(screen.queryByText('uuid-secret-1234')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /employee id/i })).not.toBeInTheDocument();

    const headerEls = screen.getAllByRole('columnheader');
    const headers = headerEls.map((el) => el.textContent?.trim());
    expect(headers).toEqual([
      'Category',
      'Employee Code',
      'Full Name',
      'Payable Days',
      'Present Days',
      'Absent Days',
      'Half Days',
      'Missing Day Count',
      'Holiday Adjustments',
    ]);
    for (const th of headerEls) {
      expect(th.className).toContain('text-center');
    }
    expect(screen.getByText('Rakesh Thakor').closest('td')?.className).toContain('text-center');

    const reportSelect = screen.getByLabelText('Report');
    const optionLabels = Array.from(reportSelect.querySelectorAll('option')).map(
      (o) => o.textContent,
    );
    expect(optionLabels).toEqual([
      'Employee Attendance Report',
      'Employee Salary Sheet',
      'Pending Salary Payments',
      'Paid Salaries History',
      'Employee Advances & Balance',
      'Salary Cost (Monthly vs Daily)',
    ]);
  });
});
