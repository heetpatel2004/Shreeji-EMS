import { ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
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
} from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { callApiRpc } from '@/lib/api-rpc';
import { getSupabaseClient } from '@/lib/supabase';

export function MfaVerifyPage() {
  const { status, refreshProfile, signOut } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-4">
        <Card className="w-full max-w-md p-6">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="mt-4 h-32 w-full" />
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
  if (status === 'mfa_enroll_required') {
    return <Navigate to="/mfa/enroll" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = code.replace(/\D/g, '');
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

    const { data: factorsData, error: listErr } = await client.auth.mfa.listFactors();
    const verifiedTotp =
      factorsData?.totp.find((f) => f.status === 'verified') ??
      factorsData?.all.find((f) => f.factor_type === 'totp' && f.status === 'verified');

    if (listErr || !verifiedTotp) {
      setSubmitting(false);
      void navigate('/mfa/enroll', { replace: true });
      return;
    }

    const { error: verifyErr } = await client.auth.mfa.challengeAndVerify({
      factorId: verifiedTotp.id,
      code: cleanCode,
    });
    setSubmitting(false);

    if (verifyErr) {
      setError(
        verifyErr.message && !verifyErr.message.toLowerCase().includes('fetch')
          ? `Verification failed: ${verifyErr.message}`
          : 'Invalid verification code. Please try again.',
      );
      return;
    }

    try {
      await callApiRpc('record_login');
    } catch {
      // Best-effort login audit stamp
    }
    await refreshProfile();
    void navigate('/', { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-card)] bg-accent-soft text-accent">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.5} />
          </div>
          <CardTitle className="text-[20px]">Two-factor verification</CardTitle>
          <CardDescription>
            Enter the 6-digit code from your authenticator app to continue.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
            {error ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger"
              >
                {error}
              </div>
            ) : null}

            <Input
              label="Authenticator code"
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
              <Button type="submit" isLoading={submitting} className="flex-1">
                Verify
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
