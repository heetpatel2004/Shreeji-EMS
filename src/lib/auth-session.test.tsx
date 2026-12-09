import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { AuthProvider } from '@/features/auth/auth-context';
import * as apiRpc from '@/lib/api-rpc';
import {
  AUTH_RELOAD_GRACE_MS,
  AUTH_UNLOAD_MARKER_KEY,
  clearAllSupabaseAuthStorage,
  markAuthSessionUnloading,
  prepareSessionScopedAuthStorage,
} from '@/lib/auth-session';
import * as supabaseLib from '@/lib/supabase';

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('session-scoped auth storage', () => {
  it('clears legacy Supabase tokens from localStorage while keeping unrelated keys', () => {
    window.localStorage.setItem('sb-ilnxnorfziisltvuvdtn-auth-token', '{"access_token":"old"}');
    window.localStorage.setItem('sb-ilnxnorfziisltvuvdtn-auth-token-code-verifier', 'verifier');
    window.localStorage.setItem('ems.ui.sidebar', 'collapsed');

    const storage = prepareSessionScopedAuthStorage();

    expect(storage).toBe(window.sessionStorage);
    expect(window.localStorage.getItem('sb-ilnxnorfziisltvuvdtn-auth-token')).toBeNull();
    expect(
      window.localStorage.getItem('sb-ilnxnorfziisltvuvdtn-auth-token-code-verifier'),
    ).toBeNull();
    expect(window.localStorage.getItem('ems.ui.sidebar')).toBe('collapsed');
  });

  it('preserves sessionStorage token on quick in-tab reload (F5) and consumes unload marker', () => {
    window.sessionStorage.setItem('sb-ilnxnorfziisltvuvdtn-auth-token', '{"access_token":"live"}');
    markAuthSessionUnloading(100_000, window.sessionStorage);

    prepareSessionScopedAuthStorage({
      navigationType: 'reload',
      now: 100_500,
    });

    expect(window.sessionStorage.getItem('sb-ilnxnorfziisltvuvdtn-auth-token')).toBe(
      '{"access_token":"live"}',
    );
    expect(window.sessionStorage.getItem(AUTH_UNLOAD_MARKER_KEY)).toBeNull();
  });

  it('clears sessionStorage token when reopened after close beyond grace window (Continue where you left off)', () => {
    window.sessionStorage.setItem('sb-ilnxnorfziisltvuvdtn-auth-token', '{"access_token":"stale"}');
    markAuthSessionUnloading(100_000, window.sessionStorage);

    prepareSessionScopedAuthStorage({
      navigationType: 'navigate',
      now: 100_000 + AUTH_RELOAD_GRACE_MS + 1,
    });

    expect(window.sessionStorage.getItem('sb-ilnxnorfziisltvuvdtn-auth-token')).toBeNull();
    expect(window.sessionStorage.getItem(AUTH_UNLOAD_MARKER_KEY)).toBeNull();
  });

  it('clears sessionStorage token on back_forward history navigation after leaving site', () => {
    window.sessionStorage.setItem('sb-ilnxnorfziisltvuvdtn-auth-token', '{"access_token":"stale"}');
    markAuthSessionUnloading(100_000, window.sessionStorage);

    prepareSessionScopedAuthStorage({
      navigationType: 'back_forward',
      now: 100_400,
    });

    expect(window.sessionStorage.getItem('sb-ilnxnorfziisltvuvdtn-auth-token')).toBeNull();
  });

  it('preserves sessionStorage token on same-tab URL navigation within grace window', () => {
    window.sessionStorage.setItem('sb-ilnxnorfziisltvuvdtn-auth-token', '{"access_token":"live"}');
    markAuthSessionUnloading(100_000, window.sessionStorage);

    prepareSessionScopedAuthStorage({
      navigationType: 'navigate',
      now: 100_400,
    });

    expect(window.sessionStorage.getItem('sb-ilnxnorfziisltvuvdtn-auth-token')).toBe(
      '{"access_token":"live"}',
    );
  });

  it('clears sessionStorage token if reload elapsed beyond grace period', () => {
    window.sessionStorage.setItem('sb-ilnxnorfziisltvuvdtn-auth-token', '{"access_token":"stale"}');
    markAuthSessionUnloading(100_000, window.sessionStorage);

    prepareSessionScopedAuthStorage({
      navigationType: 'reload',
      now: 100_000 + AUTH_RELOAD_GRACE_MS + 1,
    });

    expect(window.sessionStorage.getItem('sb-ilnxnorfziisltvuvdtn-auth-token')).toBeNull();
  });

  it('clears Supabase auth keys from both storages on clearAllSupabaseAuthStorage', () => {
    window.localStorage.setItem('sb-test-auth-token', 'a');
    window.sessionStorage.setItem('sb-test-auth-token', 'b');

    clearAllSupabaseAuthStorage();

    expect(window.localStorage.getItem('sb-test-auth-token')).toBeNull();
    expect(window.sessionStorage.getItem('sb-test-auth-token')).toBeNull();
  });

  it('marks sessionStorage unloading on pagehide and signs out on bfcache pageshow restore', async () => {
    window.sessionStorage.setItem('sb-test-auth-token', 'session-tok');
    const signOut = vi.fn().mockResolvedValue({ error: null });

    vi.spyOn(supabaseLib, 'getSupabaseClient').mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'tok-1' } },
          error: null,
        }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
        signOut,
      },
    } as unknown as ReturnType<typeof supabaseLib.getSupabaseClient>);

    vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue({
      user_id: 'u-1',
      login_id: 'USR-0001',
      display_name: 'Owner',
      email: 'owner@example.com',
      role_name: 'owner',
      is_active: true,
      mfa_required: false,
      mfa_enrolled: false,
      aal: 'aal1',
      permissions: ['employees.read'],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <AuthProvider>
            <div>App Ready</div>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(apiRpc.callApiRpc).toHaveBeenCalledWith('me');
    });

    window.dispatchEvent(new Event('pagehide'));
    expect(window.sessionStorage.getItem(AUTH_UNLOAD_MARKER_KEY)).not.toBeNull();

    const pageShow = new Event('pageshow');
    Object.defineProperty(pageShow, 'persisted', { value: true });
    window.dispatchEvent(pageShow);

    await waitFor(() => {
      expect(signOut).toHaveBeenCalledTimes(1);
    });
    expect(window.sessionStorage.getItem('sb-test-auth-token')).toBeNull();
  });
});
