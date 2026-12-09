import { KeyRound } from 'lucide-react';
import { Link } from 'react-router';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export function ForgotPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-card)] bg-accent-soft text-accent">
            <KeyRound className="h-5 w-5" strokeWidth={1.5} />
          </div>
          <CardTitle className="text-[20px]">Administrator password reset</CardTitle>
          <CardDescription>
            User accounts are managed centrally without email verification.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div
            role="status"
            className="rounded-[var(--radius-input)] border border-border bg-surface-subtle px-3 py-2.5 text-[13px] text-text"
          >
            Contact your Owner / Admin to reset your password or look up your User ID under{' '}
            <span className="font-medium">Users &amp; Roles</span>.
          </div>
          <Link to="/login">
            <Button variant="primary" className="w-full">
              Back to sign in
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
