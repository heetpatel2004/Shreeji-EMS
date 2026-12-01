import type { ReactNode } from 'react';
import { useAuth } from '@/features/auth/auth-context';
import { hasPermission, type PermissionKey } from '@/lib/permissions';

export interface PermissionGateProps {
  permission: PermissionKey;
  /** Optional explicit permission set; falls back to authenticated user's permissions when inside AuthProvider. */
  grantedPermissions?: ReadonlySet<string> | readonly string[];
  fallback?: ReactNode;
  children: ReactNode;
}

function useOptionalAuthPermissions(): ReadonlySet<string> | undefined {
  try {
    return useAuth().permissions;
  } catch {
    return undefined;
  }
}

/**
 * UI-level permission gate (convenience only; Postgres RLS & RPCs enforce authorization).
 */
export function PermissionGate({
  permission,
  grantedPermissions,
  fallback = null,
  children,
}: PermissionGateProps) {
  const ctxPermissions = useOptionalAuthPermissions();
  const effective = grantedPermissions ?? ctxPermissions;

  if (!effective) {
    return <>{fallback}</>;
  }
  return hasPermission(effective, permission) ? <>{children}</> : <>{fallback}</>;
}
