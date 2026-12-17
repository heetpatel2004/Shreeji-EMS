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
      for (const th of screen.getAllByRole('columnheader')) {
        expect(th.className).toContain('text-center');
      }
      expect(screen.getByText('Aarav Patel').closest('td')?.className).toContain('text-center');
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

  it('renders Attendance, Advances, Payroll, Documents, and Timeline tabs on EmployeeDetailPage', async () => {
    const authSpy = vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set([
        'employees.read',
        'employees.write',
        'employees.sensitive',
        'salary.view',
        'attendance.read',
        'attendance.write',
        'advances.read',
        'advances.approve',
        'payroll.read',
      ]),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      switch (fn) {
        case 'employee_detail':
          return Promise.resolve({
            employee: {
              id: 'e1',
              employee_code: 'EMP-0001',
              full_name: 'Rakesh Thakor',
              phone: '9999999999',
              email: '',
              village: 'Anand',
              address: 'Station Road',
              photo_path: null,
              joining_date: '2026-12-02',
              exit_date: null,
              status: 'active',
              created_at: '2026-12-02T00:00:00Z',
              updated_at: '2026-12-02T00:00:00Z',
              row_version: 1,
            },
            compensation: [
              {
                id: 'c1',
                category: 'monthly',
                monthly_salary: '25000.00',
                daily_rate: null,
                effective_from: '2026-12-02',
                effective_to: null,
                reason: 'Initial joining',
              },
            ],
            private: null,
          });
        case 'employee_attendance_month':
          return Promise.resolve({
            employee_id: 'e1',
            month: '2026-12',
            period_start: '2026-12-01',
            period_end: '2026-12-31',
            summary: {
              present_count: 2,
              half_day_count: 0,
              absent_count: 0,
              unmarked_scheduled_count: 1,
              scheduled_days: 3,
              payable_days: '2.00',
            },
            days: [
              {
                work_date: '2026-12-04',
                weekday: 5,
                is_scheduled: true,
                holiday_name: null,
                in_employment: true,
                attendance_id: 'att1',
                status: 'present',
                day_factor: '1.00',
                on_off_day: false,
                override_reason: null,
                row_version: 1,
              },
            ],
          });
        case 'advance_ledger':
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
                disbursement_ref: 'CASH-1',
                status: 'disbursed',
                notes: 'Emergency',
                age_days: 2,
                row_version: 1,
              },
            ],
            total: 1,
            page: 1,
            page_size: 100,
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
        case 'employee_advance_plan':
          return Promise.resolve({
            id: 'plan1',
            employee_id: 'e1',
            installment_amount: '500.00',
            effective_from: '2026-12-01',
            reason: 'Monthly cap',
            updated_at: '2026-12-02T00:00:00Z',
          });
        case 'employee_payroll_history':
          return Promise.resolve([
            {
              payroll_item_id: 'pi1',
              period_id: 'p1',
              period_label: '2026-11',
              period_start: '2026-11-01',
              period_end: '2026-11-30',
              period_status: 'paid',
              item_status: 'paid',
              current_revision: 1,
              category: 'monthly',
              scheduled_days: 26,
              payable_days: '26.00',
              gross: '25000.00',
              recovery: '0.00',
              net: '25000.00',
              paid_amount: '25000.00',
              outstanding_amount: '0.00',
              finalized_at: '2026-12-01T10:00:00Z',
              blocking_issues: [],
            },
          ]);
        case 'employee_documents_list':
          return Promise.resolve([
            {
              id: 'doc1',
              employee_id: 'e1',
              doc_type: 'Aadhaar Proof',
              storage_path: 'e1/aadhaar.pdf',
              created_at: '2026-12-02T10:00:00Z',
            },
          ]);
        case 'employee_timeline':
          return Promise.resolve([
            {
              occurred_at: '2026-12-04T05:00:00Z',
              kind: 'attendance',
              summary: 'Attendance marked Present for 2026-12-04',
              detail: 'Marked via daily grid',
            },
          ]);
        default:
          return Promise.resolve(null);
      }
    });

    const activateTab = (name: RegExp) => {
      const tab = screen.getByRole('tab', { name });
      fireEvent.mouseDown(tab, { button: 0 });
      fireEvent.click(tab);
    };

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/employees/e1']}>
            <ToastProvider>
              <Routes>
                <Route path="/employees/:id" element={<EmployeeDetailPage />} />
              </Routes>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Rakesh Thakor')).toBeInTheDocument();
      });

      activateTab(/Attendance/i);
      await waitFor(() => {
        expect(screen.getByText('P · Present')).toBeInTheDocument();
      });
      expect(screen.getByText(/Payable: 2\.00 d/)).toBeInTheDocument();

      activateTab(/Advances/i);
      await waitFor(() => {
        expect(screen.getByText('ADV-2026-00001')).toBeInTheDocument();
      });
      expect(screen.getByText(/₹500\.00/)).toBeInTheDocument();

      activateTab(/Payroll/i);
      await waitFor(() => {
        expect(screen.getByText('2026-11')).toBeInTheDocument();
      });
      expect(screen.getAllByText(/₹25,000\.00/).length).toBeGreaterThan(0);

      activateTab(/Documents/i);
      await waitFor(() => {
        expect(screen.getByText('Aadhaar Proof')).toBeInTheDocument();
      });

      activateTab(/Timeline/i);
      await waitFor(() => {
        expect(screen.getByText('Attendance marked Present for 2026-12-04')).toBeInTheDocument();
      });
    } finally {
      authSpy.mockRestore();
      rpcSpy.mockRestore();
    }
  });

  it('allows editing Pay category and Rate directly in EmployeeFormPage when permitted', async () => {
    const authSpy = vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['employees.read', 'employees.write', 'salary.view']),
      hasPerm: (p) => ['employees.read', 'employees.write', 'salary.view'].includes(p),
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'employee_detail') {
        return Promise.resolve({
          employee: {
            id: 'e1',
            employee_code: 'EMP-0001',
            full_name: 'Rakeshji Thakor',
            phone: '9999999999',
            email: '',
            village: 'Sarna',
            address: 'Sarna',
            photo_path: null,
            joining_date: '2026-12-01',
            exit_date: null,
            status: 'active',
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
            row_version: 2,
          },
          compensation: [
            {
              id: 'c1',
              category: 'monthly',
              monthly_salary: '25000.00',
              daily_rate: null,
              effective_from: '2026-12-02',
              effective_to: null,
              reason: 'Initial joining',
            },
          ],
          private: null,
        });
      }
      if (fn === 'update_employee') {
        return Promise.resolve({ id: 'e1', row_version: 3 });
      }
      if (fn === 'set_compensation') {
        return Promise.resolve({ id: 'c2', effective_from: '2026-12-17' });
      }
      return Promise.resolve(null);
    });

    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/employees/e1/edit']}>
            <ToastProvider>
              <Routes>
                <Route path="/employees/:id/edit" element={<EmployeeFormPage />} />
                <Route path="/employees/:id" element={<div>Employee Detail Screen</div>} />
              </Routes>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByDisplayValue('25000.00')).toBeInTheDocument();
      });

      // Switch pay category from Monthly Salary to Daily Wage and update rate
      fireEvent.change(screen.getByLabelText('Pay category'), { target: { value: 'daily' } });
      fireEvent.change(screen.getByLabelText('Daily Wage Rate (INR)'), {
        target: { value: '600' },
      });

      await waitFor(() => {
        expect(screen.getByLabelText('Rate change effective from (IST)')).toBeInTheDocument();
      });

      fireEvent.change(screen.getByLabelText('Reason for rate / category change'), {
        target: { value: 'Switched to daily wage' },
      });

      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => {
        expect(rpcSpy).toHaveBeenCalledWith(
          'update_employee',
          expect.objectContaining({ p_id: 'e1', p_expected_version: 2 }),
        );
        expect(rpcSpy).toHaveBeenCalledWith(
          'set_compensation',
          expect.objectContaining({
            p_employee_id: 'e1',
            p_category: 'daily',
            p_rate: 600,
            p_reason: 'Switched to daily wage',
          }),
        );
      });
    } finally {
      authSpy.mockRestore();
      rpcSpy.mockRestore();
    }
  });
});
