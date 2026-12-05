import { zodResolver } from '@hookform/resolvers/zod';
import { formatInTimeZone } from 'date-fns-tz';
import { Copy, Shield, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import {
  Badge,
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Select,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import type { ManagedUser } from '@/features/auth/types';
import { callApiRpc } from '@/lib/api-rpc';
import { invokeEdgeFunction } from '@/lib/api-rpc';
import { BUSINESS_TIMEZONE } from '@/lib/dates';

const inviteSchema = z.object({
  display_name: z.string().trim().min(2, 'Display name is required.'),
  email: z.string().trim().email('Enter a valid email address.'),
  role_name: z.enum(['owner', 'hr_operator', 'payroll_approver', 'viewer_auditor']),
});

type InviteValues = z.infer<typeof inviteSchema>;

export function UsersListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [manualInvite, setManualInvite] = useState<{
    email: string;
    link: string;
    warning?: string;
  } | null>(null);

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => callApiRpc<ManagedUser[]>('list_users'),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { display_name: '', email: '', role_name: 'hr_operator' },
  });

  const inviteMutation = useMutation({
    mutationFn: async (values: InviteValues) =>
      invokeEdgeFunction<{
        user_id: string;
        delivery?: 'email' | 'manual_link';
        invite_link?: string;
        warning?: string;
      }>('admin-user-ops', {
        action: 'create_user',
        ...values,
      }),
    onSuccess: (res, variables) => {
      setInviteOpen(false);
      reset();
      void queryClient.invalidateQueries({ queryKey: ['users'] });

      if (res.delivery === 'manual_link' && res.invite_link) {
        setManualInvite({
          email: variables.email,
          link: res.invite_link,
          warning: res.warning,
        });
        notify({
          title: 'User created (SMTP skipped)',
          description: 'Copy the one-time setup link shown to complete onboarding.',
          tone: 'warning',
        });
        return;
      }

      notify({ title: 'User invited', description: 'Invitation email sent.', tone: 'success' });
    },
    onError: (err) => {
      notify({
        title: 'Invite failed',
        description: err instanceof Error ? err.message : 'Unable to invite user.',
        tone: 'danger',
      });
    },
  });

  const filtered = (usersQuery.data ?? []).filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.display_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.role_display_name.toLowerCase().includes(q)
    );
  });

  const columns: readonly DataTableColumn<ManagedUser>[] = [
    {
      key: 'name',
      header: 'User',
      cell: (u) => (
        <div className="flex flex-col">
          <span className="font-medium text-text">{u.display_name}</span>
          <span className="text-[12px] text-text-muted">{u.email}</span>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      cell: (u) => <Badge tone="accent">{u.role_display_name}</Badge>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (u) => (
        <Badge tone={u.is_active ? 'success' : 'danger'}>
          {u.is_active ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'mfa',
      header: 'MFA',
      cell: (u) => (
        <Badge tone={u.mfa_enrolled ? 'success' : 'warning'}>
          {u.mfa_enrolled ? 'Enrolled' : 'Pending'}
        </Badge>
      ),
    },
    {
      key: 'last_login',
      header: 'Last login (IST)',
      cell: (u) =>
        u.last_login_at
          ? formatInTimeZone(new Date(u.last_login_at), BUSINESS_TIMEZONE, 'dd MMM yyyy, HH:mm')
          : 'Never',
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-text">Users & Roles</h1>
          <p className="text-[13px] text-text-muted">
            Manage team accounts, role assignments, and separately assignable privileges.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link to="/roles">
            <Button variant="secondary">
              <Shield className="h-4 w-4" strokeWidth={1.5} />
              Permission Matrix
            </Button>
          </Link>

          <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
            <DialogTrigger asChild>
              <Button variant="primary">
                <UserPlus className="h-4 w-4" strokeWidth={1.5} />
                Invite User
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Invite team user</DialogTitle>
                <DialogDescription>
                  Sends an invite email and provisions an active profile with the chosen role.
                </DialogDescription>
              </DialogHeader>
              <form
                onSubmit={(e) => void handleSubmit((vals) => inviteMutation.mutate(vals))(e)}
                className="mt-4 flex flex-col gap-4"
              >
                <Input
                  label="Full name"
                  error={errors.display_name?.message}
                  {...register('display_name')}
                />
                <Input
                  label="Work email"
                  type="email"
                  error={errors.email?.message}
                  {...register('email')}
                />
                <Select
                  label="Role"
                  error={errors.role_name?.message}
                  options={[
                    { value: 'hr_operator', label: 'HR / Attendance Operator' },
                    { value: 'payroll_approver', label: 'Payroll Approver' },
                    { value: 'viewer_auditor', label: 'Viewer / Auditor' },
                    { value: 'owner', label: 'Owner / Admin' },
                  ]}
                  {...register('role_name')}
                />
                <DialogFooter>
                  <Button
                    variant="secondary"
                    onClick={() => setInviteOpen(false)}
                    disabled={inviteMutation.isPending}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" isLoading={inviteMutation.isPending}>
                    Send Invite
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="max-w-sm">
        <Input
          aria-label="Search users"
          placeholder="Search by name, email, or role…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <DataTable
        columns={columns}
        rows={filtered}
        getRowKey={(u) => u.id}
        isLoading={usersQuery.isLoading}
        emptyMessage="No users match your search."
        onRowClick={(u) => void navigate(`/users/${u.id}`)}
      />

      <Dialog
        open={manualInvite !== null}
        onOpenChange={(open) => {
          if (!open) setManualInvite(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>One-time setup link for {manualInvite?.email}</DialogTitle>
            <DialogDescription>
              The account was created, but Supabase could not send the invite email (
              {manualInvite?.warning ?? 'SMTP limit or restriction'}). Share this one-time link with
              the user so they can set their password.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-3 rounded-[var(--radius-input)] border border-border bg-surface-subtle p-3">
            <p className="break-all font-mono text-[12px] text-text">{manualInvite?.link}</p>
          </div>
          <DialogFooter className="mt-4">
            <Button variant="secondary" onClick={() => setManualInvite(null)}>
              Close
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (manualInvite?.link && navigator.clipboard) {
                  void navigator.clipboard.writeText(manualInvite.link);
                  notify({ title: 'Invite link copied', tone: 'success' });
                }
              }}
            >
              <Copy className="h-4 w-4" strokeWidth={1.5} />
              Copy Setup Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
