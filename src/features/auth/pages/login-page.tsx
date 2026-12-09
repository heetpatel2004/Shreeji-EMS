import { zodResolver } from '@hookform/resolvers/zod';
import { Lock } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate } from 'react-router';
import { z } from 'zod';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { callApiRpc, invokeEdgeFunction } from '@/lib/api-rpc';
import { getSupabaseClient } from '@/lib/supabase';

const loginSchema = z.object({
  loginId: z.string().trim().min(1, 'User ID is required.'),
  password: z.string().min(1, 'Password is required.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { status, error: sessionError, refreshProfile } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { loginId: '', password: '' },
  });

  if (status === 'authenticated') {
    return <Navigate to="/" replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitError(null);
    const client = getSupabaseClient();
    if (!client) {
      setSubmitError('Unable to reach authentication service.');
      return;
    }

    try {
      const tokens = await invokeEdgeFunction<{
        access_token: string;
        refresh_token: string;
      }>('password-login', {
        identifier: values.loginId.trim(),
        password: values.password,
      });

      const { error: sessionErr } = await client.auth.setSession({
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
      });

      if (sessionErr) {
        setSubmitError('Invalid User ID or password.');
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('RATE_LIMITED')) {
        setSubmitError('Too many login attempts. Please wait and try again.');
      } else {
        setSubmitError('Invalid User ID or password.');
      }
      return;
    }

    try {
      await callApiRpc('record_login');
    } catch {
      // Best-effort login timestamp/audit capture
    }

    await refreshProfile();
  };

  const displayError = submitError ?? sessionError;

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-card)] bg-accent-soft text-accent">
            <Lock className="h-5 w-5" strokeWidth={1.5} />
          </div>
          <CardTitle className="text-[20px]">Sign in to Shreeji EMS</CardTitle>
          <CardDescription>
            Sign in with the User ID and password issued by your administrator. Public sign-up is
            disabled.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="flex flex-col gap-4">
            {displayError ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger"
              >
                {displayError}
              </div>
            ) : null}

            <Input
              label="User ID"
              type="text"
              placeholder="e.g. USR-0001"
              autoComplete="username"
              error={errors.loginId?.message}
              {...register('loginId')}
            />

            <Input
              label="Password"
              type="password"
              autoComplete="current-password"
              error={errors.password?.message}
              {...register('password')}
            />

            <div className="flex items-center justify-between text-[13px]">
              <Link to="/forgot-password" className="font-medium text-accent hover:underline">
                Need password help?
              </Link>
            </div>

            <Button type="submit" isLoading={isSubmitting} className="w-full">
              Sign in
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
