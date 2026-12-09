import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import * as authCtx from '@/features/auth/auth-context';
import { RolesMatrixPage, UserDetailPage, UsersListPage } from '@/features/users';
import * as apiRpc from '@/lib/api-rpc';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Users & Roles UI', () => {
  it('disables role, privilege, and deactivation controls on own account and allows admin password reset', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'self-id',
        login_id: 'USR-0001',
        email: '',
        display_name: 'Owner',
        is_active: true,
        role_id: 'r1',
        role_name: 'owner',
        role_display_name: 'Owner / Admin',
        permissions: ['users.manage'],
        mfa_required: false,
        mfa_enrolled: false,
        aal: 'aal1',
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
        login_id: 'USR-0001',
        email: '',
        display_name: 'Owner',
        role_id: 'r1',
        role_name: 'owner',
        role_display_name: 'Owner / Admin',
        is_active: true,
        mfa_required: false,
        mfa_enrolled: false,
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
    expect(screen.getByRole('button', { name: 'Reset Password' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'NewPass123' },
    });
    expect(screen.getByRole('button', { name: 'Reset Password' })).not.toBeDisabled();
  });

  it('resets another user password via admin-user-ops without email verification', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'owner-id',
        login_id: 'USR-0001',
        email: '',
        display_name: 'Owner',
        is_active: true,
        role_id: 'r1',
        role_name: 'owner',
        role_display_name: 'Owner / Admin',
        permissions: ['users.manage'],
        mfa_required: false,
        mfa_enrolled: false,
        aal: 'aal1',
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
        id: 'target-id',
        login_id: 'USR-0004',
        email: '',
        display_name: 'Ramesh',
        role_id: 'r2',
        role_name: 'hr_operator',
        role_display_name: 'HR / Attendance Operator',
        is_active: true,
        mfa_required: false,
        mfa_enrolled: false,
        last_login_at: null,
        row_version: 1,
        extra_permissions: [],
      },
    ]);

    const edgeSpy = vi.spyOn(apiRpc, 'invokeEdgeFunction').mockResolvedValue({
      user_id: 'target-id',
      login_id: 'USR-0004',
      status: 'password_reset',
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/users/target-id']}>
          <ToastProvider>
            <Routes>
              <Route path="/users/:id" element={<UserDetailPage />} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Ramesh')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Audit reason'), {
      target: { value: 'User forgot password' },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'TempPass99' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));

    await waitFor(() => {
      expect(screen.getByText('Confirm password reset')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update Password' }));

    await waitFor(() => {
      expect(edgeSpy).toHaveBeenCalledWith('admin-user-ops', {
        action: 'reset_password',
        user_id: 'target-id',
        password: 'TempPass99',
        reason: 'User forgot password',
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/TempPass99/)).toBeInTheDocument();
    });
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

  it('creates a User ID credential without email and displays copyable login details', async () => {
    vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'next_user_login_id') return Promise.resolve('USR-0004');
      return Promise.resolve([]);
    });
    const edgeSpy = vi.spyOn(apiRpc, 'invokeEdgeFunction').mockResolvedValue({
      user_id: 'u-new',
      login_id: 'USR-0004',
      status: 'active',
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <UsersListPage />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Create User' }));

    await waitFor(() => {
      expect(screen.getByLabelText('User ID')).toHaveValue('USR-0004');
    });

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Dhruv Patel' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'DhruvPass88' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'viewer_auditor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Credential' }));

    await waitFor(() => {
      expect(edgeSpy).toHaveBeenCalledWith('admin-user-ops', {
        action: 'create_user',
        display_name: 'Dhruv Patel',
        login_id: 'USR-0004',
        password: 'DhruvPass88',
        role_name: 'viewer_auditor',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('User credentials ready')).toBeInTheDocument();
    });
    expect(screen.getByText('USR-0004')).toBeInTheDocument();
    expect(screen.getByText('DhruvPass88')).toBeInTheDocument();
  });

  it('formats last_login_at in IST and renders Never when null (without MFA column)', async () => {
    vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue([
      {
        id: 'u1',
        login_id: 'USR-0001',
        email: 'nakraniheet20@gmail.com',
        display_name: 'Heet',
        role_id: 'r1',
        role_name: 'owner',
        role_display_name: 'Owner / Admin',
        is_active: true,
        mfa_required: false,
        mfa_enrolled: false,
        last_login_at: '2026-12-06T04:50:04.59393Z',
        row_version: 1,
        extra_permissions: [],
      },
      {
        id: 'u2',
        login_id: 'USR-0004',
        email: '',
        display_name: 'New User',
        role_id: 'r2',
        role_name: 'viewer_auditor',
        role_display_name: 'Viewer / Auditor',
        is_active: true,
        mfa_required: false,
        mfa_enrolled: false,
        last_login_at: null,
        row_version: 1,
        extra_permissions: [],
      },
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <UsersListPage />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Heet')).toBeInTheDocument();
    });
    expect(screen.getByText('USR-0004')).toBeInTheDocument();
    expect(screen.queryByText('MFA')).not.toBeInTheDocument();
    expect(screen.getByText('06 Dec 2026, 10:20')).toBeInTheDocument();
    expect(screen.getByText('Never')).toBeInTheDocument();
  });
});
