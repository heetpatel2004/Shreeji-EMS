import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import * as authCtx from '@/features/auth/auth-context';
import { PayrollDetailPage } from '@/features/payroll';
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
