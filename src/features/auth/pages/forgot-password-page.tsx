import { KeyRound } from 'lucide-react';
import { Link } from 'react-router';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export function ForgotPasswordPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-8 sm:px-6">
      <Card className="w-full max-w-md border-[var(--border-strong)]/80 shadow-[var(--shadow-overlay)]">
        <CardHeader className="p-6 pb-4 sm:p-7 sm:pb-4">
          <div className="mb-2.5 inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-card)] border border-accent/20 bg-accent-soft text-accent shadow-[var(--shadow-control)]">
            <KeyRound className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <CardTitle className="text-[22px] font-bold tracking-[-0.025em]">
            Administrator password reset
          </CardTitle>
          <CardDescription>
            User accounts are managed centrally without email verification.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 p-6 pt-2 sm:p-7 sm:pt-2">
          <div
            role="status"
            className="rounded-[var(--radius-input)] border border-border bg-surface-subtle px-3.5 py-3 text-[13px] leading-relaxed text-[var(--text-secondary)]"
          >
            Contact your Owner / Admin to reset your password or look up your User ID under{' '}
            <span className="font-semibold text-text">Users &amp; Roles</span>.
          </div>
          <Link to="/login">
            <Button variant="primary" size="lg" className="w-full">
              Back to sign in
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
