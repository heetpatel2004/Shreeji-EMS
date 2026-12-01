import { ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { getSupabaseClient } from '@/lib/supabase';

export function MfaEnrollPage() {
  const { refreshProfile, signOut } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const enroll = async () => {
      const client = getSupabaseClient();
      if (!client) {
        return;
      }
      const { data, error: enrollError } = await client.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Shreeji EMS Authenticator',
      });
      if (enrollError || !data) {
        setError('Unable to initialize authenticator setup.');
        return;
      }
      setFactorId(data.id);
      setQrSvg(data.totp.qr_code);
      setSecret(data.totp.secret);
    };
    void enroll();
  }, []);

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!factorId || code.trim().length < 6) {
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
      code: code.trim(),
    });
    setSubmitting(false);

    if (verifyError) {
      setError('Invalid verification code. Please try again.');
      return;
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
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger"
            >
              {error}
            </div>
          ) : null}

          {qrSvg ? (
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
              <Button type="submit" isLoading={submitting} className="flex-1">
                Verify & continue
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
