import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Skeleton,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { callApiRpc } from '@/lib/api-rpc';
import { getSupabaseClient } from '@/lib/supabase';

interface EnrolledTotpState {
  alreadyVerified?: boolean;
  factorId: string | null;
  qrSvg: string | null;
  secret: string | null;
}

const enrollPromises = new Map<string, Promise<EnrolledTotpState>>();

async function initializeTotpEnrollment(
  client: SupabaseClient,
  cacheKey: string,
): Promise<EnrolledTotpState> {
  const existing = enrollPromises.get(cacheKey);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<EnrolledTotpState> => {
    const { data: listed, error: listErr } = await client.auth.mfa.listFactors();
    if (!listErr && listed) {
      const verified =
        listed.totp?.find((f) => f.status === 'verified') ??
        listed.all?.find((f) => f.factor_type === 'totp' && f.status === 'verified');
      if (verified) {
        return { alreadyVerified: true, factorId: verified.id, qrSvg: null, secret: null };
      }

      const staleUnverified = (listed.all ?? []).filter(
        (f) => f.factor_type === 'totp' && f.status !== 'verified',
      );
      for (const stale of staleUnverified) {
        await client.auth.mfa.unenroll({ factorId: stale.id });
      }
    }

    const { data, error: enrollError } = await client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Shreeji EMS Authenticator',
    });
    if (enrollError || !data) {
      throw new Error(enrollError?.message ?? 'Unable to initialize authenticator setup.');
    }

    return {
      factorId: data.id,
      qrSvg: data.totp.qr_code,
      secret: data.totp.secret,
    };
  })().catch((err: unknown) => {
    enrollPromises.delete(cacheKey);
    throw err;
  });

  enrollPromises.set(cacheKey, run);
  return run;
}

export function MfaEnrollPage() {
  const { status, refreshProfile, signOut } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const activeCacheKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (status !== 'mfa_enroll_required') {
      return;
    }

    let cancelled = false;
    const enroll = async () => {
      setInitializing(true);
      setError(null);
      const client = getSupabaseClient();
      if (!client) {
        if (!cancelled) {
          setError('Authentication client is not configured.');
          setInitializing(false);
        }
        return;
      }

      const { data: sessionRes } = await client.auth.getSession();
      const accessToken = sessionRes.session?.access_token;
      if (!accessToken) {
        if (!cancelled) {
          setInitializing(false);
          void navigate('/login', { replace: true });
        }
        return;
      }

      activeCacheKeyRef.current = accessToken;

      try {
        const result = await initializeTotpEnrollment(client, accessToken);
        if (cancelled) return;
        if (result.alreadyVerified) {
          await refreshProfile();
          void navigate('/mfa/verify', { replace: true });
          return;
        }
        setFactorId(result.factorId);
        setQrSvg(result.qrSvg);
        setSecret(result.secret);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error && err.message
              ? err.message
              : 'Unable to initialize authenticator setup.',
          );
        }
      } finally {
        if (!cancelled) {
          setInitializing(false);
        }
      }
    };

    void enroll();
    return () => {
      cancelled = true;
    };
  }, [navigate, refreshProfile, retryCount, status]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-4">
        <Card className="w-full max-w-md p-6">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="mt-4 h-44 w-full" />
        </Card>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace />;
  }
  if (status === 'authenticated') {
    return <Navigate to="/" replace />;
  }
  if (status === 'mfa_verify_required') {
    return <Navigate to="/mfa/verify" replace />;
  }

  const handleRetrySetup = () => {
    if (activeCacheKeyRef.current) {
      enrollPromises.delete(activeCacheKeyRef.current);
    }
    setFactorId(null);
    setQrSvg(null);
    setSecret(null);
    setCode('');
    setRetryCount((n) => n + 1);
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = code.replace(/\D/g, '');
    if (!factorId) {
      setError('Authenticator setup is not ready yet. Click Retry setup.');
      return;
    }
    if (cleanCode.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }

    setSubmitting(true);
    setError(null);
    const client = getSupabaseClient();
    if (!client) {
      setSubmitting(false);
      return;
    }

    const { error: verifyError } = await client.auth.mfa.challengeAndVerify({
      factorId,
      code: cleanCode,
    });
    setSubmitting(false);

    if (verifyError) {
      setError(
        verifyError.message && !verifyError.message.toLowerCase().includes('fetch')
          ? `Verification failed: ${verifyError.message}`
          : 'Invalid or expired verification code. Wait for the next 6-digit code and try again.',
      );
      return;
    }

    if (activeCacheKeyRef.current) {
      enrollPromises.delete(activeCacheKeyRef.current);
    }
    try {
      await callApiRpc('record_login');
    } catch {
      // Best-effort login audit stamp
    }
    await refreshProfile();
    notify({ title: 'Two-factor authentication enabled', tone: 'success' });
    void navigate('/', { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-card)] bg-accent-soft text-accent">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.5} />
          </div>
          <CardTitle className="text-[20px]">Set up two-factor authentication</CardTitle>
          <CardDescription>
            Your role requires TOTP authenticator verification before accessing EMS.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {error ? (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger"
            >
              <span>{error}</span>
              <div>
                <Button type="button" variant="secondary" size="sm" onClick={handleRetrySetup}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry setup
                </Button>
              </div>
            </div>
          ) : null}

          {initializing ? (
            <Skeleton className="h-52 w-full" />
          ) : qrSvg ? (
            <div className="flex flex-col items-center gap-2 rounded-[var(--radius-card)] border border-border bg-surface-subtle p-4">
              <img src={qrSvg} alt="TOTP enrollment QR code" className="h-44 w-44" />
              {secret ? (
                <p className="font-mono text-[12px] text-text-muted break-all">
                  Manual key: {secret}
                </p>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={(e) => void handleVerify(e)} className="flex flex-col gap-4">
            <Input
              label="6-digit authenticator code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => void signOut()}
                className="flex-1"
              >
                Sign out
              </Button>
              <Button
                type="submit"
                isLoading={submitting}
                disabled={initializing || !factorId}
                className="flex-1"
              >
                Verify & continue
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
