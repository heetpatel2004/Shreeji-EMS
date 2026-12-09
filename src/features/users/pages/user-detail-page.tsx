import { ArrowLeft, Copy, Eye, EyeOff, KeyRound, RefreshCw, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Input,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import type { ManagedUser } from '@/features/auth/types';
import { formatLoginCredentials, generateReadablePassword } from '@/features/users/utils';
import { callApiRpc, invokeEdgeFunction } from '@/lib/api-rpc';

const EXTRA_PRIVILEGES = [
  { key: 'payroll.approve', label: 'payroll.approve — Finalize & reopen payroll' },
  { key: 'payment.record', label: 'payment.record — Record & reverse salary payments' },
  { key: 'export.run', label: 'export.run — Export CSV, XLSX, and PDF reports' },
  { key: 'audit.view', label: 'audit.view — Inspect append-only audit trail' },
  { key: 'salary.view', label: 'salary.view — View employee rates and salaries' },
] as const;

type PendingAction =
  | { kind: 'role'; roleName: string; reason: string }
  | { kind: 'permissions'; keys: string[]; reason: string }
  | { kind: 'active'; nextActive: boolean; reason: string }
  | { kind: 'reset_password'; password: string; reason: string }
  | null;

export function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => callApiRpc<ManagedUser[]>('list_users'),
  });

  const targetUser = (usersQuery.data ?? []).find((u) => u.id === id);

  const [selectedRole, setSelectedRole] = useState<string>('');
  const [selectedExtra, setSelectedExtra] = useState<string[] | null>(null);
  const [reason, setReason] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(true);
  const [lastResetCredentials, setLastResetCredentials] = useState<{
    loginId: string;
    password: string;
  } | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);

  const isSelf = Boolean(currentUser && targetUser && currentUser.id === targetUser.id);
  const activeRole = selectedRole || targetUser?.role_name || 'hr_operator';
  const activeExtra = selectedExtra ?? targetUser?.extra_permissions ?? [];

  const roleMutation = useMutation({
    mutationFn: async (input: { roleName: string; reason: string }) => {
      if (!targetUser) throw new Error('User not found');
      return callApiRpc('set_user_role', {
        p_user_id: targetUser.id,
        p_role_name: input.roleName,
        p_reason: input.reason,
        p_expected_version: targetUser.row_version,
      });
    },
    onSuccess: () => {
      notify({ title: 'User role updated', tone: 'success' });
      setPending(null);
      setReason('');
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => {
      notify({
        title: 'Role update failed',
        description: err instanceof Error ? err.message : 'Unable to update role.',
        tone: 'danger',
      });
    },
  });

  const permsMutation = useMutation({
    mutationFn: async (input: { keys: string[]; reason: string }) => {
      if (!targetUser) throw new Error('User not found');
      return callApiRpc('set_user_permissions', {
        p_user_id: targetUser.id,
        p_permission_keys: input.keys,
        p_reason: input.reason,
      });
    },
    onSuccess: () => {
      notify({ title: 'Extra privileges updated', tone: 'success' });
      setPending(null);
      setReason('');
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => {
      notify({
        title: 'Privilege update failed',
        description: err instanceof Error ? err.message : 'Unable to update privileges.',
        tone: 'danger',
      });
    },
  });

  const activeMutation = useMutation({
    mutationFn: async (input: { nextActive: boolean; reason: string }) => {
      if (!targetUser) throw new Error('User not found');
      if (!input.nextActive) {
        await invokeEdgeFunction<{ user_id: string; status: string }>('admin-user-ops', {
          action: 'deactivate_user',
          user_id: targetUser.id,
          reason: input.reason,
          expected_version: targetUser.row_version,
        });
        return;
      }
      await callApiRpc('set_user_active', {
        p_user_id: targetUser.id,
        p_is_active: input.nextActive,
        p_reason: input.reason,
        p_expected_version: targetUser.row_version,
      });
    },
    onSuccess: () => {
      notify({ title: 'Account status updated', tone: 'success' });
      setPending(null);
      setReason('');
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => {
      notify({
        title: 'Status update failed',
        description: err instanceof Error ? err.message : 'Unable to update account status.',
        tone: 'danger',
      });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: async (input: { password: string; reason: string }) => {
      if (!targetUser) throw new Error('User not found');
      return invokeEdgeFunction<{ user_id: string; login_id: string; status: string }>(
        'admin-user-ops',
        {
          action: 'reset_password',
          user_id: targetUser.id,
          password: input.password,
          reason: input.reason,
        },
      );
    },
    onSuccess: (res, variables) => {
      notify({
        title: 'Password updated',
        description: `New password saved for ${res.login_id ?? targetUser?.login_id}.`,
        tone: 'success',
      });
      setLastResetCredentials({
        loginId: res.login_id || targetUser?.login_id || '',
        password: variables.password,
      });
      setNewPassword('');
      setPending(null);
      setReason('');
    },
    onError: (err) => {
      notify({
        title: 'Password reset failed',
        description: err instanceof Error ? err.message : 'Unable to reset password.',
        tone: 'danger',
      });
    },
  });

  if (usersQuery.isLoading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!targetUser) {
    return (
      <div className="flex flex-col gap-4">
        <Link to="/users" className="inline-flex items-center gap-1.5 text-[13px] text-accent">
          <ArrowLeft className="h-4 w-4" /> Back to Users
        </Link>
        <p className="text-[14px] text-text-muted">User not found.</p>
      </div>
    );
  }

  const toggleExtraPerm = (key: string) => {
    setSelectedExtra((prev) => {
      const base = prev ?? targetUser.extra_permissions;
      return base.includes(key) ? base.filter((k) => k !== key) : [...base, key];
    });
  };

  const trimmedReason = reason.trim();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-1">
          <Link to="/users" className="inline-flex items-center gap-1.5 text-[13px] text-accent">
            <ArrowLeft className="h-4 w-4" /> Back to Users
          </Link>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[24px] font-semibold tracking-tight text-text">
              {targetUser.display_name}
            </h1>
            <Badge tone={targetUser.is_active ? 'success' : 'danger'}>
              {targetUser.is_active ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <p className="font-mono text-[13px] text-text-muted">
            {targetUser.login_id}
            {targetUser.email ? ` · ${targetUser.email}` : ''}
          </p>
        </div>
      </div>

      {isSelf ? (
        <div
          role="note"
          className="flex items-center gap-2.5 rounded-[var(--radius-card)] border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            Self-modification disabled: you cannot change your own role, extra privileges, or active
            status (AUTH-03).
          </span>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Change Reason (Required & Audited)</CardTitle>
          <CardDescription>
            Every role, privilege, or account status change writes an append-only audit event.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Textarea
            label="Audit reason"
            placeholder="e.g. Granting payment.record privilege per owner approval"
            value={reason}
            disabled={isSelf}
            onChange={(e) => setReason(e.target.value)}
          />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Role Assignment</CardTitle>
            <CardDescription>Current role: {targetUser.role_display_name}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Select
              label="Role"
              value={activeRole}
              disabled={isSelf}
              onChange={(e) => setSelectedRole(e.target.value)}
              options={[
                { value: 'owner', label: 'Owner / Admin' },
                { value: 'hr_operator', label: 'HR / Attendance Operator' },
                { value: 'payroll_approver', label: 'Payroll Approver' },
                { value: 'viewer_auditor', label: 'Viewer / Auditor' },
              ]}
            />
            <Button
              variant="primary"
              disabled={isSelf || !trimmedReason || activeRole === targetUser.role_name}
              onClick={() =>
                setPending({ kind: 'role', roleName: activeRole, reason: trimmedReason })
              }
            >
              Save Role Change
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Separately Assignable Privileges</CardTitle>
            <CardDescription>
              Additive grants layered on top of role permissions (PRD §2).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {EXTRA_PRIVILEGES.map((priv) => (
              <label
                key={priv.key}
                className="flex cursor-pointer items-center gap-2.5 text-[13px] text-text"
              >
                <input
                  type="checkbox"
                  disabled={isSelf}
                  checked={activeExtra.includes(priv.key)}
                  onChange={() => toggleExtraPerm(priv.key)}
                  className="h-4 w-4 rounded border-border accent-accent"
                />
                <span>{priv.label}</span>
              </label>
            ))}
            <div className="pt-2">
              <Button
                variant="secondary"
                disabled={isSelf || !trimmedReason}
                onClick={() =>
                  setPending({ kind: 'permissions', keys: activeExtra, reason: trimmedReason })
                }
              >
                Save Extra Privileges
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Account Status</CardTitle>
            <CardDescription>
              Deactivating immediately revokes active sessions and blocks all API/RLS access.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant={targetUser.is_active ? 'danger' : 'primary'}
              disabled={isSelf || !trimmedReason}
              onClick={() =>
                setPending({
                  kind: 'active',
                  nextActive: !targetUser.is_active,
                  reason: trimmedReason,
                })
              }
            >
              {targetUser.is_active ? 'Deactivate User' : 'Reactivate User'}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-accent" strokeWidth={1.5} />
              <CardTitle>Password Management</CardTitle>
            </div>
            <CardDescription>
              Set a new password directly for{' '}
              <span className="font-mono">{targetUser.login_id}</span>. No email verification
              required.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Input
                  label="New password"
                  type={showResetPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Minimum 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowResetPassword((prev) => !prev)}
              >
                {showResetPassword ? (
                  <EyeOff className="h-4 w-4" strokeWidth={1.5} />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.5} />
                )}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setNewPassword(generateReadablePassword())}
              >
                <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
                Generate
              </Button>
            </div>
            <div>
              <Button
                variant="secondary"
                disabled={newPassword.length < 8}
                onClick={() =>
                  setPending({
                    kind: 'reset_password',
                    password: newPassword,
                    reason: trimmedReason || 'Admin password reset',
                  })
                }
              >
                Reset Password
              </Button>
            </div>

            {lastResetCredentials ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-success/30 bg-success-soft p-3 text-[12px]">
                <div className="font-mono text-text">
                  ID: <strong>{lastResetCredentials.loginId}</strong> · Pass:{' '}
                  <strong>{lastResetCredentials.password}</strong>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(
                        formatLoginCredentials(
                          lastResetCredentials.loginId,
                          lastResetCredentials.password,
                        ),
                      );
                      notify({ title: 'Login credentials copied', tone: 'success' });
                    }
                  }}
                >
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Copy
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={
          pending?.kind === 'reset_password'
            ? 'Confirm password reset'
            : 'Confirm access control change'
        }
        description={
          pending ? `Reason: "${pending.reason}". This change is audited immediately.` : ''
        }
        entityLabel={`${targetUser.display_name} (${targetUser.login_id})`}
        confirmLabel={pending?.kind === 'reset_password' ? 'Update Password' : 'Confirm Change'}
        tone={pending?.kind === 'active' && !pending.nextActive ? 'danger' : 'accent'}
        isSubmitting={
          roleMutation.isPending ||
          permsMutation.isPending ||
          activeMutation.isPending ||
          resetPasswordMutation.isPending
        }
        onConfirm={() => {
          if (!pending) return;
          if (pending.kind === 'role') {
            roleMutation.mutate({ roleName: pending.roleName, reason: pending.reason });
          } else if (pending.kind === 'permissions') {
            permsMutation.mutate({ keys: pending.keys, reason: pending.reason });
          } else if (pending.kind === 'reset_password') {
            resetPasswordMutation.mutate({ password: pending.password, reason: pending.reason });
          } else {
            activeMutation.mutate({ nextActive: pending.nextActive, reason: pending.reason });
          }
        }}
      />
    </div>
  );
}
