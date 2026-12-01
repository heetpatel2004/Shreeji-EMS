import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import * as authCtx from '@/features/auth/auth-context';
import { RolesMatrixPage, UserDetailPage } from '@/features/users';
import * as apiRpc from '@/lib/api-rpc';

describe('Users & Roles UI', () => {
  it('disables role, privilege, and deactivation controls on own account', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'self-id',
        email: 'owner@example.com',
        display_name: 'Owner',
        is_active: true,
        role_id: 'r1',
        role_name: 'owner',
        role_display_name: 'Owner / Admin',
        permissions: ['users.manage'],
        mfa_required: true,
        mfa_enrolled: true,
        aal: 'aal2',
        last_login_at: null,
      },
      error: null,
      permissions: new Set(['users.manage']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue([
      {
        id: 'self-id',
        email: 'owner@example.com',
        display_name: 'Owner',
        role_id: 'r1',
        role_name: 'owner',
        role_display_name: 'Owner / Admin',
        is_active: true,
        mfa_required: true,
        mfa_enrolled: true,
        last_login_at: null,
        row_version: 1,
        extra_permissions: [],
      },
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/users/self-id']}>
          <ToastProvider>
            <Routes>
              <Route path="/users/:id" element={<UserDetailPage />} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Self-modification disabled/)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Save Role Change' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Deactivate User' })).toBeDisabled();
  });

  it('filters permissions in RolesMatrixPage via "Who can…?" lookup', async () => {
    vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({
      roles: [
        {
          id: 'r1',
          name: 'owner',
          display_name: 'Owner / Admin',
          description: '',
          is_system: true,
        },
        {
          id: 'r2',
          name: 'hr_operator',
          display_name: 'HR Operator',
          description: '',
          is_system: true,
        },
      ],
      permissions: [
        { key: 'payroll.approve', module: 'payroll', description: 'Finalize payroll' },
        { key: 'employees.read', module: 'employees', description: 'View employees' },
      ],
      role_permissions: [
        { role_id: 'r1', permission_key: 'payroll.approve' },
        { role_id: 'r1', permission_key: 'employees.read' },
        { role_id: 'r2', permission_key: 'employees.read' },
      ],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <RolesMatrixPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('payroll.approve')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Who can…?'), {
      target: { value: 'payroll.approve' },
    });

    expect(screen.getByText('payroll.approve')).toBeInTheDocument();
    expect(screen.queryByText('employees.read')).not.toBeInTheDocument();
  });
});
