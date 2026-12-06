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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-text">Payroll Periods</h1>
          <p className="text-[13px] text-text-muted">
            Lifecycle: Draft → Reviewed → Finalized (immutable) → Paid.
          </p>
        </div>

        <PermissionGate permission="payroll.prepare">
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            New Payroll Period
          </Button>
        </PermissionGate>
      </div>

      <DataTable
        columns={columns}
        rows={periodsQuery.data ?? []}
        getRowKey={(p) => p.id}
        isLoading={periodsQuery.isLoading}
        emptyMessage="No payroll periods yet. Create your first period to begin."
        onRowClick={(p) => void navigate(`/payroll/${p.id}`)}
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
