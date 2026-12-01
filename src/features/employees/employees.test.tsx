import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import * as authCtx from '@/features/auth/auth-context';
import { EmployeeDetailPage, EmployeeFormPage, EmployeesListPage } from '@/features/employees';
import * as apiRpc from '@/lib/api-rpc';

describe('Employees feature', () => {
  it('hides Current Rate column when user lacks salary.view', async () => {
    const authSpy = vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['employees.read']),
      hasPerm: (p) => p === 'employees.read',
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({
      rows: [
        {
          id: 'e1',
          employee_code: 'EMP-0001',
          full_name: 'Aarav Patel',
          phone: '9999999999',
          email: '',
          village: 'Anand',
          photo_path: null,
          joining_date: '2026-11-01',
          exit_date: null,
          status: 'active',
          category: 'monthly',
          current_rate: null,
          row_version: 1,
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
    });

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ToastProvider>
              <EmployeesListPage />
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Aarav Patel')).toBeInTheDocument();
      });
      expect(screen.getByText(/Anand/)).toBeInTheDocument();
      expect(screen.queryByText('Current Rate')).not.toBeInTheDocument();
    } finally {
      authSpy.mockRestore();
      rpcSpy.mockRestore();
    }
  });

  it('displays Village in EmployeeDetailPage profile details and form', async () => {
    const authSpy = vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['employees.read', 'employees.write']),
      hasPerm: (p) => p === 'employees.read' || p === 'employees.write',
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({
      employee: {
        id: 'e1',
        employee_code: 'EMP-0001',
        full_name: 'Aarav Patel',
        phone: '9999999999',
        email: 'aarav@example.com',
        village: 'Karamsad',
        address: 'Main Bazaar',
        photo_path: null,
        joining_date: '2026-11-01',
        exit_date: null,
        status: 'active',
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
        row_version: 1,
      },
      compensation: [],
      private: null,
    });

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/employees/e1']}>
            <ToastProvider>
              <Routes>
                <Route path="/employees/:id" element={<EmployeeDetailPage />} />
                <Route path="/employees/:id/edit" element={<EmployeeFormPage />} />
              </Routes>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Karamsad')).toBeInTheDocument();
      });
      expect(screen.getByText('Village')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Edit Profile' }));
      await waitFor(() => {
        expect(screen.getByDisplayValue('Karamsad')).toBeInTheDocument();
      });

      fireEvent.change(screen.getByLabelText('Village'), { target: { value: 'Vasad' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => {
        const updateCall = rpcSpy.mock.calls.find(([fn]) => fn === 'update_employee');
        expect(updateCall?.[1]).toMatchObject({
          p_id: 'e1',
          p_payload: { village: 'Vasad' },
        });
      });
    } finally {
      authSpy.mockRestore();
      rpcSpy.mockRestore();
    }
  });
});
