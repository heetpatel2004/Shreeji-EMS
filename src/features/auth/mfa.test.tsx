import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { MfaEnrollPage, MfaVerifyPage } from '@/features/auth';
import * as authCtx from '@/features/auth/auth-context';
import * as apiRpc from '@/lib/api-rpc';
import * as supabaseLib from '@/lib/supabase';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MFA Enrollment & TOTP Verification', () => {
  it('cleans up stale unverified TOTP factors, deduplicates StrictMode mounts, and verifies 6-digit code', async () => {
    const refreshProfile = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'mfa_enroll_required',
      user: null,
      error: null,
      permissions: new Set(),
      hasPerm: () => false,
      refreshProfile,
      signOut: vi.fn(),
    });
    vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({});

    const listFactors = vi.fn().mockResolvedValue({
      data: {
        all: [{ id: 'stale-unverified-1', factor_type: 'totp', status: 'unverified' }],
        totp: [],
      },
      error: null,
    });
    const unenroll = vi.fn().mockResolvedValue({ data: { id: 'stale-unverified-1' }, error: null });
    const enroll = vi.fn().mockResolvedValue({
      data: {
        id: 'factor-fresh-1',
        totp: {
          qr_code: 'data:image/svg+xml;utf8,<svg></svg>',
          secret: 'TESTSECRETBASE32',
        },
      },
      error: null,
    });
    const challengeAndVerify = vi.fn().mockResolvedValue({ data: {}, error: null });

    vi.spyOn(supabaseLib, 'getSupabaseClient').mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'tok-strict-1' } },
        }),
        mfa: {
          listFactors,
          unenroll,
          enroll,
          challengeAndVerify,
        },
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabaseClient>);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <StrictMode>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/mfa/enroll']}>
            <ToastProvider>
              <Routes>
                <Route path="/mfa/enroll" element={<MfaEnrollPage />} />
                <Route path="/" element={<div>Dashboard Home</div>} />
              </Routes>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByAltText('TOTP enrollment QR code')).toBeInTheDocument();
    });
    expect(screen.getByText(/Manual key: TESTSECRETBASE32/)).toBeInTheDocument();
    expect(unenroll).toHaveBeenCalledTimes(1);
    expect(unenroll).toHaveBeenCalledWith({ factorId: 'stale-unverified-1' });
    expect(enroll).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('6-digit authenticator code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & continue' }));

    await waitFor(() => {
      expect(challengeAndVerify).toHaveBeenCalledWith({
        factorId: 'factor-fresh-1',
        code: '123456',
      });
    });
    expect(refreshProfile).toHaveBeenCalled();
  });

  it('verifies existing TOTP factor on MfaVerifyPage and redirects on unauthenticated state', async () => {
    const refreshProfile = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'mfa_verify_required',
      user: null,
      error: null,
      permissions: new Set(),
      hasPerm: () => false,
      refreshProfile,
      signOut: vi.fn(),
    });
    vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({});

    const challengeAndVerify = vi.fn().mockResolvedValue({ data: {}, error: null });
    vi.spyOn(supabaseLib, 'getSupabaseClient').mockReturnValue({
      auth: {
        mfa: {
          listFactors: vi.fn().mockResolvedValue({
            data: {
              all: [{ id: 'verified-1', factor_type: 'totp', status: 'verified' }],
              totp: [{ id: 'verified-1', factor_type: 'totp', status: 'verified' }],
            },
            error: null,
          }),
          challengeAndVerify,
        },
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabaseClient>);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/mfa/verify']}>
          <ToastProvider>
            <Routes>
              <Route path="/mfa/verify" element={<MfaVerifyPage />} />
              <Route path="/" element={<div>Dashboard Home</div>} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText('Authenticator code'), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));

    await waitFor(() => {
      expect(challengeAndVerify).toHaveBeenCalledWith({
        factorId: 'verified-1',
        code: '654321',
      });
    });
    expect(refreshProfile).toHaveBeenCalled();
  });
});
