import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, Wrench } from 'lucide-react';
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
import { getSupabaseClient } from '@/lib/supabase';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { status, error: sessionError, refreshProfile, devLogin } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  if (status === 'authenticated') {
    return <Navigate to="/" replace />;
  }
  if (status === 'mfa_enroll_required') {
    return <Navigate to="/mfa/enroll" replace />;
  }
  if (status === 'mfa_verify_required') {
    return <Navigate to="/mfa/verify" replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitError(null);
    const client = getSupabaseClient();
    if (!client) {
      setSubmitError('Unable to reach authentication service.');
      return;
    }

    const { error } = await client.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });

    if (error) {
      // Generic message prevents account enumeration (TRD §4.1)
      setSubmitError('Invalid email or password.');
      return;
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
            Accounts are provisioned by your administrator. Public sign-up is disabled.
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
              label="Email"
              type="email"
              autoComplete="email"
              error={errors.email?.message}
              {...register('email')}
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
                Forgot password?
              </Link>
            </div>

            <Button type="submit" isLoading={isSubmitting} className="w-full">
              Sign in
            </Button>
          </form>

          {import.meta.env.DEV && devLogin ? (
            <div className="mt-5 border-t border-border pt-4">
              <div className="rounded-[var(--radius-input)] border border-warning/30 bg-warning-soft p-3 text-[12px] text-text-muted">
                <p className="font-medium text-text">Developer UI bypass</p>
                <p className="mt-1">
                  Skips login and MFA screens in dev mode only so you can preview routes. Backend
                  Supabase RPCs still require an authenticated session.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  className="mt-3 w-full"
                  onClick={devLogin}
                >
                  <Wrench className="h-4 w-4" strokeWidth={1.5} />
                  Developer Login (Dev Only)
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
