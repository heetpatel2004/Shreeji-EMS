import { zodResolver } from '@hookform/resolvers/zod';
import { formatInTimeZone } from 'date-fns-tz';
import { Copy, Eye, EyeOff, RefreshCw, Shield, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  PageHeader,
  Select,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import type { ManagedUser } from '@/features/auth/types';
import { formatLoginCredentials, generateReadablePassword } from '@/features/users/utils';
import { callApiRpc, invokeEdgeFunction } from '@/lib/api-rpc';
import { BUSINESS_TIMEZONE } from '@/lib/dates';

const createUserSchema = z.object({
  display_name: z.string().trim().min(2, 'Full name is required.'),
  login_id: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9._-]{3,40}$/,
      'User ID must be 3–40 characters (letters, numbers, ., _, or -).',
    ),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password cannot exceed 128 characters.'),
  role_name: z.enum(['owner', 'hr_operator', 'payroll_approver', 'viewer_auditor']),
});

type CreateUserValues = z.infer<typeof createUserSchema>;

export function UsersListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(true);
  const [createdCredentials, setCreatedCredentials] = useState<{
    displayName: string;
    roleName: string;
    loginId: string;
    password: string;
  } | null>(null);

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => callApiRpc<ManagedUser[]>('list_users'),
  });

  const nextIdQuery = useQuery({
    queryKey: ['next-user-login-id'],
    queryFn: () => callApiRpc<string>('next_user_login_id'),
    enabled: createOpen,
  });

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      display_name: '',
      login_id: '',
      password: '',
      role_name: 'hr_operator',
    },
  });

  useEffect(() => {
    if (!createOpen) return;
    if (nextIdQuery.data && !getValues('login_id')) {
      setValue('login_id', nextIdQuery.data, { shouldValidate: false });
    }
    if (!getValues('password')) {
      setValue('password', generateReadablePassword(), { shouldValidate: false });
    }
  }, [createOpen, getValues, nextIdQuery.data, setValue]);

  const createMutation = useMutation({
    mutationFn: async (values: CreateUserValues) =>
      invokeEdgeFunction<{
        user_id: string;
        login_id: string;
        status: string;
      }>('admin-user-ops', {
        action: 'create_user',
        display_name: values.display_name,
        login_id: values.login_id,
        password: values.password,
        role_name: values.role_name,
      }),
    onSuccess: (res, variables) => {
      setCreateOpen(false);
      reset({
        display_name: '',
        login_id: '',
        password: '',
        role_name: 'hr_operator',
      });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['next-user-login-id'] });

      setCreatedCredentials({
        displayName: variables.display_name.trim(),
        roleName: variables.role_name,
        loginId: res.login_id || variables.login_id.trim(),
        password: variables.password,
      });

      notify({
        title: 'User credential created',
        description: `${variables.display_name.trim()} can sign in immediately with User ID ${res.login_id || variables.login_id.trim()}.`,
        tone: 'success',
      });
    },
    onError: (err) => {
      notify({
        title: 'User creation failed',
        description: err instanceof Error ? err.message : 'Unable to create user credential.',
        tone: 'danger',
      });
    },
  });

  const filtered = (usersQuery.data ?? []).filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.display_name.toLowerCase().includes(q) ||
      (u.login_id ?? '').toLowerCase().includes(q) ||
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
          <span className="font-mono text-[12px] text-text-muted">
            {u.login_id}
            {u.email ? ` · ${u.email}` : ''}
          </span>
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
      <PageHeader
        eyebrow="Access Control"
        title="Users & Roles"
        description="Create user ID credentials, reset passwords, and manage role assignments."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Link to="/roles" className="flex-1 sm:flex-none">
              <Button variant="secondary" className="w-full sm:w-auto">
                <Shield className="h-4 w-4" strokeWidth={1.5} />
                Permission Matrix
              </Button>
            </Link>

            <Dialog
              open={createOpen}
              onOpenChange={(open) => {
                setCreateOpen(open);
                if (!open) {
                  reset({ display_name: '', login_id: '', password: '', role_name: 'hr_operator' });
                }
              }}
            >
              <DialogTrigger asChild>
                <Button variant="primary" className="flex-1 sm:flex-none">
                  <UserPlus className="h-4 w-4" strokeWidth={1.5} />
                  Create User
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create user credential</DialogTitle>
                  <DialogDescription>
                    Assign a User ID, password, and role. The account is active immediately without
                    email verification.
                  </DialogDescription>
                </DialogHeader>
                <form
                  onSubmit={(e) => void handleSubmit((vals) => createMutation.mutate(vals))(e)}
                  className="mt-4 flex flex-col gap-4"
                >
                  <Input
                    label="Full name"
                    placeholder="e.g. Dhruv Patel"
                    error={errors.display_name?.message}
                    {...register('display_name')}
                  />

                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <Input
                        label="User ID"
                        placeholder="e.g. USR-0004"
                        className="font-mono"
                        helperText="3–40 characters (letters, numbers, ., _, or -)."
                        error={errors.login_id?.message}
                        {...register('login_id')}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      className="mb-0.5 shrink-0"
                      onClick={() => {
                        if (nextIdQuery.data) {
                          setValue('login_id', nextIdQuery.data, { shouldValidate: true });
                        }
                      }}
                    >
                      Auto ID
                    </Button>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <Input
                          label="Password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          helperText="Minimum 8 characters."
                          error={errors.password?.message}
                          {...register('password')}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="mb-0.5 shrink-0"
                        onClick={() => setShowPassword((prev) => !prev)}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" strokeWidth={1.5} />
                        ) : (
                          <Eye className="h-4 w-4" strokeWidth={1.5} />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="mb-0.5 shrink-0"
                        onClick={() =>
                          setValue('password', generateReadablePassword(), { shouldValidate: true })
                        }
                      >
                        <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
                        Generate
                      </Button>
                    </div>
                  </div>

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
                      type="button"
                      variant="secondary"
                      onClick={() => setCreateOpen(false)}
                      disabled={createMutation.isPending}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" isLoading={createMutation.isPending}>
                      Create Credential
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        }
      />

      <Card className="p-3.5 sm:p-4">
        <div className="max-w-sm">
          <Input
            aria-label="Search users"
            placeholder="Search by name, User ID, or role…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </Card>

      <DataTable
        columns={columns}
        rows={filtered}
        getRowKey={(u) => u.id}
        isLoading={usersQuery.isLoading}
        emptyMessage="No users match your search."
        onRowClick={(u) => void navigate(`/users/${u.id}`)}
        renderMobileCard={(u) => (
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold text-text">{u.display_name}</div>
                <div className="truncate font-mono text-[12px] text-text-muted">
                  {u.login_id}
                  {u.email ? ` · ${u.email}` : ''}
                </div>
              </div>
              <Badge tone={u.is_active ? 'success' : 'danger'}>
                {u.is_active ? 'Active' : 'Inactive'}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px]">
              <Badge tone="accent">{u.role_display_name}</Badge>
              <span className="text-text-muted">
                Last login:{' '}
                <strong className="font-medium text-text">
                  {u.last_login_at
                    ? formatInTimeZone(
                        new Date(u.last_login_at),
                        BUSINESS_TIMEZONE,
                        'dd MMM yyyy, HH:mm',
                      )
                    : 'Never'}
                </strong>
              </span>
            </div>
          </div>
        )}
      />

      <Dialog
        open={createdCredentials !== null}
        onOpenChange={(open) => {
          if (!open) setCreatedCredentials(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>User credentials ready</DialogTitle>
            <DialogDescription>
              Share this User ID and password with {createdCredentials?.displayName}. They can sign
              in immediately without email verification or authenticator codes.
            </DialogDescription>
          </DialogHeader>
          {createdCredentials ? (
            <div className="mt-3 flex flex-col gap-2 rounded-[var(--radius-input)] border border-border bg-surface-subtle p-3 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="text-text-muted">User ID</span>
                <span className="font-mono font-semibold text-text">
                  {createdCredentials.loginId}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-text-muted">Password</span>
                <span className="font-mono font-semibold text-text">
                  {createdCredentials.password}
                </span>
              </div>
            </div>
          ) : null}
          <DialogFooter className="mt-4">
            <Button variant="secondary" onClick={() => setCreatedCredentials(null)}>
              Done
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (createdCredentials && navigator.clipboard) {
                  void navigator.clipboard.writeText(
                    formatLoginCredentials(createdCredentials.loginId, createdCredentials.password),
                  );
                  notify({ title: 'Login credentials copied', tone: 'success' });
                }
              }}
            >
              <Copy className="h-4 w-4" strokeWidth={1.5} />
              Copy Credentials
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
