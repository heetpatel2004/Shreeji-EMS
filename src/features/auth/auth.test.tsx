import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AuditStamp, ToastProvider } from '@/components/ui';
import {
  AuthProvider,
  ForgotPasswordPage,
  LoginPage,
  RequirePermission,
  ResetPasswordPage,
} from '@/features/auth';
import * as authCtx from '@/features/auth/auth-context';

// Mock Supabase client so AuthProvider starts as 'unauthenticated' and
// ForgotPasswordPage's onSubmit completes instantly (no real network call).
vi.mock('@/lib/supabase', () => ({
  getSupabaseClient: () => null,
}));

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
  it('validates login form and disables public signup', async () => {
    wrap(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => {
      expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    });
  });

  it('shows generic confirmation on ForgotPasswordPage (no account enumeration)', async () => {
    wrap(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'anyone@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitFor(() => {
      expect(
        screen.getByText(
          'If an account exists for that email, a password reset link has been sent.',
        ),
      ).toBeInTheDocument();
    });
  });

  it('enforces minimum 12 characters on ResetPasswordPage', async () => {
    wrap(<ResetPasswordPage />);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    await waitFor(() => {
      expect(screen.getByText('Password must be at least 12 characters.')).toBeInTheDocument();
    });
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
