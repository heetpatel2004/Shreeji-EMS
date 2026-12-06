import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import * as authCtx from '@/features/auth/auth-context';
import { RolesMatrixPage, UserDetailPage, UsersListPage } from '@/features/users';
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

  it('invites team user and shows one-time setup link if SMTP delivery falls back', async () => {
    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue([]);
    const edgeSpy = vi.spyOn(apiRpc, 'invokeEdgeFunction').mockResolvedValue({
      user_id: 'u-new',
      delivery: 'manual_link',
      invite_link: 'https://example.supabase.co/auth/v1/verify?token=demo',
      warning: 'SMTP restricted',
    });

    try {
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

      fireEvent.click(screen.getByRole('button', { name: 'Invite User' }));
      fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Dhruv Patel' } });
      fireEvent.change(screen.getByLabelText('Work email'), {
        target: { value: 'dhruv@example.com' },
      });
      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'viewer_auditor' } });
      fireEvent.click(screen.getByRole('button', { name: 'Send Invite' }));

      await waitFor(() => {
        expect(edgeSpy).toHaveBeenCalledWith('admin-user-ops', {
          action: 'create_user',
          display_name: 'Dhruv Patel',
          email: 'dhruv@example.com',
          role_name: 'viewer_auditor',
        });
      });

      await waitFor(() => {
        expect(screen.getByText('One-time setup link for dhruv@example.com')).toBeInTheDocument();
      });
      expect(
        screen.getByText('https://example.supabase.co/auth/v1/verify?token=demo'),
      ).toBeInTheDocument();
    } finally {
      rpcSpy.mockRestore();
      edgeSpy.mockRestore();
    }
  });

  it('formats last_login_at in IST and renders Never when null', async () => {
    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue([
      {
        id: 'u1',
        email: 'nakraniheet20@gmail.com',
        display_name: 'Heet',
        role_id: 'r1',
        role_name: 'owner',
        role_display_name: 'Owner / Admin',
        is_active: true,
        mfa_required: true,
        mfa_enrolled: true,
        last_login_at: '2026-12-06T04:50:04.59393Z',
        row_version: 1,
        extra_permissions: [],
      },
      {
        id: 'u2',
        email: 'new@example.com',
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

    try {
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
      expect(screen.getByText('06 Dec 2026, 10:20')).toBeInTheDocument();
      expect(screen.getByText('Never')).toBeInTheDocument();
    } finally {
      rpcSpy.mockRestore();
    }
  });
});
