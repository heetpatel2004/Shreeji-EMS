import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  Button,
  DataTable,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  PageHeader,
  PermissionGate,
  StatusBadge,
  useToast,
  type DataTableColumn,
  type StatusVariant,
} from '@/components/ui';
import { useAuth } from '@/features/auth';
import type { PayrollPeriodSummary } from '@/features/payroll/types';
import { callApiRpc } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';
import { formatDate, formatINR } from '@/lib/format';

function periodBadgeStatus(status: PayrollPeriodSummary['status']): StatusVariant {
  if (status === 'finalized' || status === 'closed') return 'finalized';
  if (status === 'reviewed') return 'reviewed';
  return 'draft';
}

export function PayrollPeriodsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { hasPerm } = useAuth();
  const canSalary = hasPerm('salary.view');

  const today = todayInBusinessTZ();
  const [createOpen, setCreateOpen] = useState(false);
  const [label, setLabel] = useState(() => today.slice(0, 7));
  const [startDate, setStartDate] = useState(() => `${today.slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(today);

  const periodsQuery = useQuery({
    queryKey: ['payroll-periods'],
    queryFn: () => callApiRpc<PayrollPeriodSummary[]>('list_payroll_periods'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      callApiRpc<{ id: string }>('create_payroll_period', {
        p_start: startDate,
        p_end: endDate,
        p_label: label.trim(),
      }),
    onSuccess: (res) => {
      notify({ title: 'Payroll period created', tone: 'success' });
      setCreateOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['payroll-periods'] });
      void navigate(`/payroll/${res.id}`);
    },
    onError: (err) => {
      notify({
        title: 'Create failed',
        description: err instanceof Error ? err.message : 'Unable to create payroll period.',
        tone: 'danger',
      });
    },
  });

  const columns: readonly DataTableColumn<PayrollPeriodSummary>[] = [
    {
      key: 'label',
      header: 'Period',
      align: 'center',
      cell: (p) => <span className="font-mono font-semibold text-text">{p.label}</span>,
    },
    {
      key: 'range',
      header: 'Date Range',
      align: 'center',
      cell: (p) => `${formatDate(p.period_start)} – ${formatDate(p.period_end)}`,
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      cell: (p) => <StatusBadge status={periodBadgeStatus(p.status)} />,
    },
    {
      key: 'employees',
      header: 'Employees',
      align: 'center',
      cell: (p) => p.employee_count,
    },
    ...(canSalary
      ? [
          {
            key: 'gross',
            header: 'Gross',
            align: 'center' as const,
            cell: (p: PayrollPeriodSummary) => (p.gross_total ? formatINR(p.gross_total) : '—'),
          },
          {
            key: 'net',
            header: 'Net Payable',
            align: 'center' as const,
            cell: (p: PayrollPeriodSummary) => (p.net_total ? formatINR(p.net_total) : '—'),
          },
          {
            key: 'paid',
            header: 'Paid',
            align: 'center' as const,
            cell: (p: PayrollPeriodSummary) => (p.paid_total ? formatINR(p.paid_total) : '—'),
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Compensation & Runs"
        title="Payroll Periods"
        description="Lifecycle: Draft → Reviewed → Finalized (immutable) → Paid."
        actions={
          <PermissionGate permission="payroll.prepare">
            <Button
              variant="primary"
              onClick={() => setCreateOpen(true)}
              className="w-full sm:w-auto"
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              New Payroll Period
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        columns={columns}
        rows={periodsQuery.data ?? []}
        getRowKey={(p) => p.id}
        isLoading={periodsQuery.isLoading}
        emptyMessage="No payroll periods yet. Create your first period to begin."
        onRowClick={(p) => void navigate(`/payroll/${p.id}`)}
        renderMobileCard={(p) => (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-[15px] font-bold text-text">{p.label}</div>
                <div className="text-[12px] text-text-muted">
                  {formatDate(p.period_start)} – {formatDate(p.period_end)} ·{' '}
                  <span className="num font-medium text-text">{p.employee_count} employees</span>
                </div>
              </div>
              <StatusBadge status={periodBadgeStatus(p.status)} />
            </div>
            {canSalary ? (
              <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-input)] bg-surface-subtle/70 p-2 text-center text-[11px]">
                <div>
                  <div className="text-text-muted">Gross</div>
                  <div className="num font-semibold text-text">
                    {p.gross_total ? formatINR(p.gross_total) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-text-muted">Net</div>
                  <div className="num font-bold text-text">
                    {p.net_total ? formatINR(p.net_total) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-text-muted">Paid</div>
                  <div className="num font-semibold text-success">
                    {p.paid_total ? formatINR(p.paid_total) : '—'}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Payroll Period</DialogTitle>
            <DialogDescription>
              Non-overlapping date range; binds the current calendar version and settings.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Input
              label="Period Label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. 2026-11"
            />
            <DatePicker label="Period Start (IST)" value={startDate} onChange={setStartDate} />
            <DatePicker label="Period End (IST)" value={endDate} onChange={setEndDate} />
            {endDate > today ? (
              <p className="rounded-[var(--radius-input)] border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-warning">
                End date is in the future. Payroll cannot be marked reviewed or finalized until all
                scheduled working days through {formatDate(endDate)} are marked.
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!label.trim()}
              isLoading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Create Period
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
