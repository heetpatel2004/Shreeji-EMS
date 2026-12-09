import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuditStamp, ToastProvider } from '@/components/ui';
import {
  AuthProvider,
  ForgotPasswordPage,
  LoginPage,
  RequireAuth,
  RequirePermission,
} from '@/features/auth';
import * as authCtx from '@/features/auth/auth-context';
import * as apiRpc from '@/lib/api-rpc';
import * as supabaseLib from '@/lib/supabase';

afterEach(() => {
  vi.restoreAllMocks();
});

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider>{ui}</AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Auth & Access UI', () => {
  it('validates User ID & Password login inputs and disables public signup', async () => {
    wrap(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => {
      expect(screen.getByText('User ID is required.')).toBeInTheDocument();
      expect(screen.getByText('Password is required.')).toBeInTheDocument();
    });
    expect(screen.queryByText(/sign up/i)).not.toBeInTheDocument();
  });

  it('signs in with admin-issued User ID and Password without MFA prompts', async () => {
    const refreshProfile = vi.fn().mockResolvedValue(undefined);
    const setSession = vi.fn().mockResolvedValue({ data: { session: {} }, error: null });

    vi.spyOn(supabaseLib, 'getSupabaseClient').mockReturnValue({
      auth: { setSession },
    } as unknown as ReturnType<typeof supabaseLib.getSupabaseClient>);

    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'unauthenticated',
      user: null,
      error: null,
      permissions: new Set(),
      hasPerm: () => false,
      refreshProfile,
      signOut: vi.fn(),
    });

    const edgeSpy = vi.spyOn(apiRpc, 'invokeEdgeFunction').mockResolvedValue({
      access_token: 'jwt-access',
      refresh_token: 'jwt-refresh',
    });
    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue(undefined);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <LoginPage />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText('User ID'), { target: { value: 'USR-0004' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Shreeji99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(edgeSpy).toHaveBeenCalledWith('password-login', {
        identifier: 'USR-0004',
        password: 'Shreeji99',
      });
    });
    expect(setSession).toHaveBeenCalledWith({
      access_token: 'jwt-access',
      refresh_token: 'jwt-refresh',
    });
    expect(rpcSpy).toHaveBeenCalledWith('record_login');
    expect(refreshProfile).toHaveBeenCalledTimes(1);
  });

  it('shows admin-managed password help without email recovery on ForgotPasswordPage', () => {
    wrap(<ForgotPasswordPage />);
    expect(screen.getByText('Administrator password reset')).toBeInTheDocument();
    expect(
      screen.getByText(/Contact your Owner \/ Admin to reset your password/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('renders protected content directly when authenticated without MFA redirect', () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'u-1',
        login_id: 'USR-0001',
        email: '',
        display_name: 'Owner',
        is_active: true,
        role_id: 'r1',
        role_name: 'owner',
        role_display_name: 'Owner / Admin',
        permissions: ['payroll.approve'],
        mfa_required: false,
        mfa_enrolled: false,
        aal: 'aal1',
        last_login_at: null,
      },
      error: null,
      permissions: new Set(['payroll.approve']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route
              path="/"
              element={
                <RequireAuth>
                  <div>Dashboard Content</div>
                </RequireAuth>
              }
            />
            <Route path="/login" element={<div>Login Screen</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Dashboard Content')).toBeInTheDocument();
  });

  it('blocks unauthorized users in RequirePermission', () => {
    const authSpy = vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['employees.read']),
      hasPerm: (p) => p === 'employees.read',
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    try {
      const qc = new QueryClient();
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <RequirePermission permission="audit.view">
              <div>Secret Audit Log</div>
            </RequirePermission>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(screen.getByText('Access denied')).toBeInTheDocument();
      expect(screen.queryByText('Secret Audit Log')).not.toBeInTheDocument();
    } finally {
      authSpy.mockRestore();
    }
  });

  it('renders AuditStamp timestamps in IST', () => {
    render(
      <AuditStamp
        createdAt="2026-11-29T09:30:00Z"
        createdBy="Owner"
        updatedAt="2026-11-29T10:00:00Z"
        updatedBy="Admin"
      />,
    );
    expect(screen.getByText(/Created 29 Nov 2026, 15:00 IST by Owner/)).toBeInTheDocument();
    expect(screen.getByText(/Last modified 29 Nov 2026, 15:30 IST by Admin/)).toBeInTheDocument();
  });

  it('does not expose any developer login bypass option on LoginPage', () => {
    wrap(<LoginPage />);
    expect(screen.queryByRole('button', { name: /Developer Login/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Developer UI bypass/i)).not.toBeInTheDocument();
  });
});
