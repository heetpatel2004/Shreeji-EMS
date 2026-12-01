import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { EmptyState, Skeleton } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import type { PermissionKey } from '@/lib/permissions';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-3 p-10">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-2/3" />
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (status === 'mfa_enroll_required') {
    return <Navigate to="/mfa/enroll" replace />;
  }

  if (status === 'mfa_verify_required') {
    return <Navigate to="/mfa/verify" replace />;
  }

  return <>{children}</>;
}

export function RequirePermission({
  permission,
  children,
}: {
  permission: PermissionKey;
  children: ReactNode;
}) {
  const { hasPerm } = useAuth();

  if (!hasPerm(permission)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Access denied"
        description={`You do not have the "${permission}" permission required to view this screen.`}
      />
    );
  }

  return <>{children}</>;
}
