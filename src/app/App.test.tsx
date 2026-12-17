import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { AppShell } from '@/app/app-shell';
import { ToastProvider } from '@/components/ui';
import * as authCtx from '@/features/auth/auth-context';

// Mock the Supabase client so AuthProvider starts as 'unauthenticated' immediately
vi.mock('@/lib/supabase', () => ({
  getSupabaseClient: () => null,
}));

describe('App unauthenticated flow', () => {
  it('redirects unauthenticated users to /login with no public sign-up link', async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign in to Shreeji EMS' })).toBeInTheDocument();
    });
    expect(screen.queryByText(/sign up/i)).not.toBeInTheDocument();
  });
});

describe('AppShell authenticated behavior', () => {
  const renderShell = (perms: string[]) => {
    const qc = new QueryClient();
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'u1',
        login_id: 'USR-0002',
        email: 'hr@example.com',
        display_name: 'HR Operator',
        is_active: true,
        role_id: 'r2',
        role_name: 'hr_operator',
        role_display_name: 'HR / Attendance Operator',
        permissions: perms,
        mfa_required: false,
        mfa_enrolled: false,
        aal: 'aal1',
        last_login_at: null,
      },
      error: null,
      permissions: new Set(perms),
      hasPerm: (p) => perms.includes(p),
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <AppShell>
              <h1>Dashboard</h1>
            </AppShell>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it('hides Users & Roles and Audit nav items when permissions are lacking', () => {
    renderShell(['employees.read', 'attendance.read']);
    expect(screen.getAllByRole('link', { name: 'Employees' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Users & Roles' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Audit' })).not.toBeInTheDocument();
  });

  it('toggles sidebar collapse state and opens command palette with Ctrl+K', () => {
    renderShell(['employees.read', 'users.manage']);
    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter screens')).toBeInTheDocument();
  });

  it('opens and closes the mobile navigation drawer from More and menu controls', () => {
    renderShell(['employees.read', 'attendance.read', 'payroll.read', 'users.manage']);

    const moreButton = screen.getByRole('button', { name: 'More navigation' });
    expect(moreButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(moreButton);

    const drawer = screen.getByRole('dialog', { name: 'Shreeji EMS' });
    expect(drawer).toBeInTheDocument();
    expect(within(drawer).getByText('HR Operator')).toBeInTheDocument();
    expect(within(drawer).queryByText(/KPIs, Action Inbox/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close navigation menu' }));
    expect(screen.queryByRole('dialog', { name: 'Shreeji EMS' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    expect(screen.getByRole('dialog', { name: 'Shreeji EMS' })).toBeInTheDocument();
  });
});
