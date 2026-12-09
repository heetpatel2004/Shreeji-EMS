import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui';
import type { MeResponse } from '@/features/auth/types';
import { callApiRpc } from '@/lib/api-rpc';
import { clearAllSupabaseAuthStorage, markAuthSessionUnloading } from '@/lib/auth-session';
import { hasPermission, type PermissionKey } from '@/lib/permissions';
import { getSupabaseClient } from '@/lib/supabase';

export const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
export const INACTIVITY_WARNING_MS = 28 * 60 * 1000;

export type AuthStatus =
  'loading' | 'unauthenticated' | 'mfa_enroll_required' | 'mfa_verify_required' | 'authenticated';

export interface AuthContextValue {
  status: AuthStatus;
  user: MeResponse | null;
  error: string | null;
  permissions: ReadonlySet<string>;
  hasPerm: (permission: PermissionKey) => boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>(() =>
    getSupabaseClient() ? 'loading' : 'unauthenticated',
  );
  const [user, setUser] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inactivityWarnOpen, setInactivityWarnOpen] = useState(false);

  const warnTimerRef = useRef<number | null>(null);
  const logoutTimerRef = useRef<number | null>(null);
  const statusRef = useRef<AuthStatus>(status);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const clearTimers = useCallback(() => {
    if (warnTimerRef.current !== null) {
      window.clearTimeout(warnTimerRef.current);
      warnTimerRef.current = null;
    }
    if (logoutTimerRef.current !== null) {
      window.clearTimeout(logoutTimerRef.current);
      logoutTimerRef.current = null;
    }
  }, []);

  const signOut = useCallback(async () => {
    clearTimers();
    setInactivityWarnOpen(false);
    const client = getSupabaseClient();
    try {
      if (client) {
        await client.auth.signOut();
      }
    } finally {
      clearAllSupabaseAuthStorage();
      queryClient.clear();
      setUser(null);
      setStatus('unauthenticated');
    }
  }, [clearTimers, queryClient]);

  const refreshProfile = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setUser(null);
      setStatus('unauthenticated');
      return;
    }

    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError || !sessionData.session) {
      setUser(null);
      setStatus('unauthenticated');
      return;
    }

    try {
      const me = await callApiRpc<MeResponse>('me');
      setError(null);
      setUser(me);
      if (me.mfa_required && me.aal !== 'aal2') {
        setStatus(me.mfa_enrolled ? 'mfa_verify_required' : 'mfa_enroll_required');
      } else {
        setStatus('authenticated');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify session.';
      setError(msg.includes('ACCOUNT_INACTIVE') ? 'Your account has been deactivated.' : msg);
      try {
        await client.auth.signOut();
      } finally {
        clearAllSupabaseAuthStorage();
        queryClient.clear();
        setUser(null);
        setStatus('unauthenticated');
      }
    }
  }, [queryClient]);

  useEffect(() => {
    const handlePageHide = () => {
      markAuthSessionUnloading();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted && statusRef.current !== 'unauthenticated') {
        void signOut();
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [signOut]);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange(() => {
      void refreshProfile();
    });

    const timer = window.setTimeout(() => {
      void refreshProfile();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [refreshProfile]);

  const resetInactivityTimers = useCallback(() => {
    clearTimers();
    if (status === 'unauthenticated' || status === 'loading') {
      return;
    }
    warnTimerRef.current = window.setTimeout(() => {
      setInactivityWarnOpen(true);
    }, INACTIVITY_WARNING_MS);

    logoutTimerRef.current = window.setTimeout(() => {
      void signOut();
    }, INACTIVITY_TIMEOUT_MS);
  }, [clearTimers, signOut, status]);

  useEffect(() => {
    if (status === 'unauthenticated' || status === 'loading') {
      clearTimers();
      return;
    }

    resetInactivityTimers();
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll'];
    const handleActivity = () => {
      if (!inactivityWarnOpen) {
        resetInactivityTimers();
      }
    };
    for (const evt of events) {
      window.addEventListener(evt, handleActivity, { passive: true });
    }
    return () => {
      clearTimers();
      for (const evt of events) {
        window.removeEventListener(evt, handleActivity);
      }
    };
  }, [clearTimers, inactivityWarnOpen, resetInactivityTimers, status]);

  const permissions = useMemo(() => new Set<string>(user?.permissions ?? []), [user?.permissions]);

  const hasPerm = useCallback(
    (permission: PermissionKey) => hasPermission(permissions, permission),
    [permissions],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      error,
      permissions,
      hasPerm,
      refreshProfile,
      signOut,
    }),
    [error, hasPerm, permissions, refreshProfile, signOut, status, user],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <Dialog open={inactivityWarnOpen} onOpenChange={setInactivityWarnOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Session expiring soon</DialogTitle>
            <DialogDescription>
              You have been inactive for 28 minutes. For security, you will be signed out in 2
              minutes.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => void signOut()}>
              Sign out now
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setInactivityWarnOpen(false);
                resetInactivityTimers();
              }}
            >
              Stay signed in
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
