import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { AdvanceDetailPage, AdvancesListPage } from '@/features/advances';
import * as authCtx from '@/features/auth/auth-context';
import * as apiRpc from '@/lib/api-rpc';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AdvanceDetailPage reversal dialog', () => {
  it('renders reversal reason textarea inside modal and submits reverse_advance RPC', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['advances.read', 'advances.write', 'advances.approve', 'salary.view']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'advance_ledger') {
        return Promise.resolve({
          rows: [
            {
              id: 'adv1',
              reference: 'ADV-2026-00001',
              employee_id: 'e1',
              employee_code: 'EMP-0001',
              full_name: 'Rakesh Thakor',
              amount: '150.00',
              recovered: '0.00',
              outstanding: '150.00',
              requested_on: '2026-12-02',
              disbursed_on: '2026-12-02',
              method: 'cash',
              disbursement_ref: 'CASH-01',
              status: 'disbursed',
              notes: 'Emergency',
              age_days: 2,
              row_version: 3,
            },
          ],
          total: 1,
          page: 1,
          page_size: 200,
          totals: {
            original: '150.00',
            recovered: '0.00',
            outstanding: '150.00',
            bucket_0_30: '150.00',
            bucket_31_60: '0.00',
            bucket_61_90: '0.00',
            bucket_90_plus: '0.00',
          },
        });
      }
      return Promise.resolve({ id: 'adv1', status: 'reversed' });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/advances/adv1']}>
          <ToastProvider>
            <Routes>
              <Route path="/advances/:id" element={<AdvanceDetailPage />} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('ADV-2026-00001')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Reverse Advance/i }));
    const reasonInput = await screen.findByLabelText(/Reversal reason/i);
    fireEvent.change(reasonInput, { target: { value: 'Duplicate entry' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Reversal/i }));

    await waitFor(() => {
      expect(rpcSpy).toHaveBeenCalledWith('reverse_advance', {
        p_id: 'adv1',
        p_reason: 'Duplicate entry',
        p_expected_version: 3,
      });
    });
  });

  it('centers all columns in AdvancesListPage table', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['advances.read', 'salary.view']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({
      rows: [
        {
          id: 'adv1',
          reference: 'ADV-2026-00001',
          employee_id: 'e1',
          employee_code: 'EMP-0001',
          full_name: 'Rakesh Thakor',
          amount: '150.00',
          recovered: '0.00',
          outstanding: '150.00',
          requested_on: '2026-12-02',
          disbursed_on: '2026-12-02',
          method: 'cash',
          disbursement_ref: 'CASH-01',
          status: 'disbursed',
          notes: '',
          age_days: 4,
          row_version: 1,
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
      totals: {
        original: '150.00',
        recovered: '0.00',
        outstanding: '150.00',
        bucket_0_30: '150.00',
        bucket_31_60: '0.00',
        bucket_61_90: '0.00',
        bucket_90_plus: '0.00',
      },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <AdvancesListPage />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('ADV-2026-00001')).toBeInTheDocument();
    });
    for (const th of screen.getAllByRole('columnheader')) {
      expect(th.className).toContain('text-center');
    }
    expect(screen.getByText('ADV-2026-00001').closest('td')?.className).toContain('text-center');
  });
});
