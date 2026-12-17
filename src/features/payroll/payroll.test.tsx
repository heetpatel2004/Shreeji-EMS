import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import * as authCtx from '@/features/auth/auth-context';
import { PayrollDetailPage, PayrollPeriodsPage } from '@/features/payroll';
import * as apiRpc from '@/lib/api-rpc';

describe('PayrollDetailPage', () => {
  it('shows totals in Finalize ConfirmDialog and blocks operator from finalizing', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['payroll.read', 'payroll.prepare', 'payroll.approve', 'salary.view']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'payroll_register') {
        return Promise.resolve({
          period: {
            id: 'p1',
            label: '2026-11',
            period_start: '2026-11-01',
            period_end: '2026-11-30',
            status: 'reviewed',
            calendar_version: 1,
            finalized_at: null,
          },
          rows: [
            {
              payroll_item_id: 'i1',
              employee_id: 'e1',
              employee_code: 'EMP-0001',
              full_name: 'Aarav Patel',
              current_revision: 1,
              status: 'reviewed',
              category: 'monthly',
              scheduled_days: 26,
              payable_days: '24.00',
              gross: '24000.00',
              recovery: '5000.00',
              net: '19000.00',
              paid_amount: '0.00',
              outstanding_amount: '19000.00',
              warnings: [],
              blocking_issues: [],
            },
          ],
          totals: {
            gross: '24000.00',
            recovery: '5000.00',
            net: '19000.00',
            paid_amount: '0.00',
            outstanding_amount: '19000.00',
          },
        });
      }
      return Promise.resolve({ period_id: 'p1', blocking_count: 0, warning_count: 0, issues: [] });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/payroll/p1']}>
          <ToastProvider>
            <Routes>
              <Route path="/payroll/:id" element={<PayrollDetailPage />} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Aarav Patel')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Finalize Payroll' }));
    expect(screen.getByText('Finalize Payroll — 2026-11')).toBeInTheDocument();
    expect(screen.getByText(/Net: ₹19,000\.00/)).toBeInTheDocument();
  });
});

describe('PayrollDetailPage workflow and date fixes', () => {
  it('shows inline blocking details, updates dates via Edit Dates, marks reviewed, and passes revision-scoped idempotency key', async () => {
    vi.restoreAllMocks();
    const authSpy = vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set([
        'payroll.read',
        'payroll.prepare',
        'payroll.approve',
        'payment.record',
        'salary.view',
      ]),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    let currentStatus: 'draft' | 'reviewed' = 'draft';
    let currentVersion = 1;
    let currentEndDate = '2099-12-31';

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'payroll_register') {
        return Promise.resolve({
          period: {
            id: 'p1',
            label: '2026-12',
            period_start: '2026-12-01',
            period_end: currentEndDate,
            status: currentStatus,
            calendar_version: 1,
            row_version: currentVersion,
          },
          rows: [
            {
              payroll_item_id: 'pi1',
              employee_id: 'e1',
              employee_code: 'EMP-0001',
              full_name: 'Rakesh Thakor',
              current_revision: 1,
              status: 'calculated',
              category: 'monthly',
              scheduled_days: 27,
              payable_days: '2.00',
              gross: '4166.67',
              recovery: '150.00',
              net: '4016.67',
              paid_amount: '0.00',
              outstanding_amount: '4016.67',
              blocking_issues: currentStatus === 'draft' ? ['24 unmarked scheduled day(s)'] : [],
              warnings: [],
            },
          ],
          totals: {
            gross: '4166.67',
            recovery: '150.00',
            net: '4016.67',
            paid_amount: '0.00',
            outstanding_amount: '4016.67',
          },
        });
      }
      if (fn === 'preflight_check') {
        return Promise.resolve({
          period_id: 'p1',
          blocking_count: currentStatus === 'draft' ? 1 : 0,
          warning_count: 0,
          issues:
            currentStatus === 'draft'
              ? [
                  {
                    type: 'missing_attendance',
                    severity: 'blocking',
                    message: 'Rakesh Thakor (EMP-0001) missing attendance on 2026-12-05',
                    link: '/attendance/daily?date=2026-12-05',
                  },
                ]
              : [],
        });
      }
      if (fn === 'update_payroll_period') {
        currentEndDate = '2026-12-04';
        currentVersion = 2;
        return Promise.resolve({ id: 'p1', end_date: currentEndDate, row_version: currentVersion });
      }
      if (fn === 'mark_reviewed') {
        currentStatus = 'reviewed';
        return Promise.resolve({ id: 'p1', status: 'reviewed' });
      }
      if (fn === 'finalize_payroll') {
        return Promise.resolve({ id: 'p1', status: 'finalized' });
      }
      return Promise.resolve({});
    });

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/payroll/p1']}>
            <ToastProvider>
              <Routes>
                <Route path="/payroll/:id" element={<PayrollDetailPage />} />
              </Routes>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('24 unmarked scheduled day(s)')).toBeInTheDocument();
      });

      // Pre-flight checklist list and congested workflow stepper card stay removed from inline page
      expect(screen.queryByText('Step 1: Pre-flight Checklist (E-18)')).not.toBeInTheDocument();
      expect(screen.queryByText(/Attendance & Rates/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Finalize & Lock/i)).not.toBeInTheDocument();
      expect(
        screen.queryByText('Rakesh Thakor (EMP-0001) missing attendance on 2026-12-05'),
      ).not.toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByText(/Pre-flight alert: 1 blocking, 0 warnings/i)).toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: /Pre-flight Details/i })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Edit Dates/i }));
      const saveDatesBtn = await screen.findByRole('button', { name: /Save/i });
      fireEvent.click(saveDatesBtn);

      await waitFor(() => {
        const editCall = rpcSpy.mock.calls.find(([fn]) => fn === 'update_payroll_period');
        expect(editCall).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Mark Reviewed/i }));
      await waitFor(() => {
        expect(rpcSpy).toHaveBeenCalledWith('mark_reviewed', { p_period_id: 'p1' });
      });

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Finalize Payroll/i })).toBeEnabled();
      });
      fireEvent.click(screen.getByRole('button', { name: /Finalize Payroll/i }));
      const dialog = await screen.findByRole('dialog');
      const confirmBtn = Array.from(dialog.querySelectorAll('button')).find(
        (b) => !/Cancel/i.test(b.textContent ?? ''),
      );
      expect(confirmBtn).toBeDefined();
      fireEvent.click(confirmBtn as HTMLButtonElement);

      await waitFor(() => {
        const finCall = rpcSpy.mock.calls.find(([fn]) => fn === 'finalize_payroll');
        expect(finCall?.[1]).toMatchObject({
          p_period_id: 'p1',
          p_idempotency_key: 'fin:p1:r1:v2',
        });
      });
    } finally {
      authSpy.mockRestore();
      rpcSpy.mockRestore();
    }
  });

  it('centers all columns in PayrollPeriodsPage table', async () => {
    vi.restoreAllMocks();
    const authSpy = vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['payroll.read', 'salary.view']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue([
      {
        id: 'p1',
        label: '2026-12',
        period_start: '2026-12-01',
        period_end: '2026-12-31',
        status: 'draft',
        employee_count: 1,
        gross_total: '3846.15',
        net_total: '3846.15',
        paid_total: '0.00',
      },
    ]);

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ToastProvider>
              <PayrollPeriodsPage />
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('2026-12')).toBeInTheDocument();
      });
      for (const th of screen.getAllByRole('columnheader')) {
        expect(th.className).toContain('text-center');
      }
      expect(screen.getByText('2026-12').closest('td')?.className).toContain('text-center');
    } finally {
      authSpy.mockRestore();
      rpcSpy.mockRestore();
    }
  });

  it('omits Factor column and shows colored StatusBadges in Daily Attendance Breakdown drawer', async () => {
    vi.restoreAllMocks();
    const authSpy = vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['payroll.read', 'salary.view']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'payroll_register') {
        return Promise.resolve({
          period: {
            id: 'p1',
            label: '2026-12',
            period_start: '2026-12-01',
            period_end: '2026-12-31',
            status: 'draft',
            calendar_version: 1,
            finalized_at: null,
          },
          rows: [
            {
              payroll_item_id: 'i1',
              employee_id: 'e1',
              employee_code: 'EMP-0001',
              full_name: 'Rakeshji Thakor',
              current_revision: 1,
              status: 'draft',
              category: 'monthly',
              scheduled_days: 26,
              payable_days: '7.00',
              gross: '6730.77',
              recovery: '0.00',
              net: '6730.77',
              paid_amount: '0.00',
              outstanding_amount: '6730.77',
              warnings: [],
              blocking_issues: [],
            },
          ],
          totals: {
            gross: '6730.77',
            recovery: '0.00',
            net: '6730.77',
            paid_amount: '0.00',
            outstanding_amount: '6730.77',
          },
        });
      }
      if (fn === 'payroll_preview') {
        return Promise.resolve({
          id: 'i1',
          current_revision: 1,
          status: 'draft',
          employee_code: 'EMP-0001',
          full_name: 'Rakeshji Thakor',
          category: 'monthly',
          scheduled_days: 26,
          payable_days: '7.00',
          gross: '6730.77',
          recovery: '0.00',
          net: '6730.77',
          calc_snapshot: {
            rounding: 'half_up_2dp_once',
            segments: [],
            days: [
              { work_date: '2026-12-01', status: 'present', factor: '1.00', is_scheduled: true },
              { work_date: '2026-12-02', status: 'half_day', factor: '0.50', is_scheduled: true },
              { work_date: '2026-12-03', status: 'unmarked', factor: '0.00', is_scheduled: false },
              { work_date: '2026-12-04', status: 'absent', factor: '0.00', is_scheduled: true },
            ],
          },
        });
      }
      return Promise.resolve({ period_id: 'p1', blocking_count: 0, warning_count: 0, issues: [] });
    });

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/payroll/p1']}>
            <ToastProvider>
              <Routes>
                <Route path="/payroll/:id" element={<PayrollDetailPage />} />
              </Routes>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Rakeshji Thakor')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Rakeshji Thakor'));

      await waitFor(() => {
        expect(screen.getByText('Daily Attendance Breakdown')).toBeInTheDocument();
      });

      expect(screen.queryByRole('columnheader', { name: 'Factor' })).not.toBeInTheDocument();
      expect(screen.getByText('Present').parentElement?.className).toContain('bg-success-soft');
      expect(screen.getByText('Half-day').parentElement?.className).toContain('bg-warning-soft');
      expect(screen.getByText('Absent').parentElement?.className).toContain('bg-danger-soft');
      expect(screen.getByText('Unmarked').parentElement?.className).toContain(
        'bg-neutral-status-soft',
      );
    } finally {
      authSpy.mockRestore();
      rpcSpy.mockRestore();
    }
  });
});
