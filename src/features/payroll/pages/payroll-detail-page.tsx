import {
  AlertTriangle,
  ArrowLeft,
  CalendarRange,
  CheckCircle2,
  CreditCard,
  FileDown,
  Lock,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  DataTable,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  Input,
  KPI,
  PermissionGate,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
  type DataTableColumn,
  type StatusVariant,
} from '@/components/ui';
import { useAuth } from '@/features/auth';
import type {
  PayrollPreviewResponse,
  PayrollRegisterResponse,
  PayrollRegisterRow,
  PreflightCheckResponse,
} from '@/features/payroll/types';
import { callApiRpc, invokeEdgeFunction } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';
import { formatDate, formatINR } from '@/lib/format';

function mapItemStatus(s: PayrollRegisterRow['status']): StatusVariant {
  if (s === 'partially_paid') return 'partially-paid';
  if (s === 'paid') return 'paid';
  if (s === 'finalized') return 'finalized';
  if (s === 'reviewed') return 'reviewed';
  return 'draft';
}

export function PayrollDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { hasPerm } = useAuth();
  const canSalary = hasPerm('salary.view');

  const [categoryTab, setCategoryTab] = useState<'all' | 'monthly' | 'daily'>('all');
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const [payRow, setPayRow] = useState<PayrollRegisterRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => todayInBusinessTZ());
  const [payMethod, setPayMethod] = useState<'cash' | 'bank' | 'upi'>('bank');
  const [payRef, setPayRef] = useState('');
  const [workflowError, setWorkflowError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editLabel, setEditLabel] = useState('');
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [preflightOpen, setPreflightOpen] = useState(false);
  const notifiedPreflightRef = useRef<string | null>(null);

  const registerQuery = useQuery({
    queryKey: ['payroll-register', id],
    enabled: Boolean(id),
    queryFn: () =>
      callApiRpc<PayrollRegisterResponse>('payroll_register', {
        p_period_id: id,
        p_filters: {},
      }),
  });

  const preflightQuery = useQuery({
    queryKey: ['payroll-preflight', id],
    enabled: Boolean(id),
    queryFn: () => callApiRpc<PreflightCheckResponse>('preflight_check', { p_period_id: id }),
  });

  const periodStatus = registerQuery.data?.period.status;
  useEffect(() => {
    const isLockedPeriod =
      !periodStatus || periodStatus === 'finalized' || periodStatus === 'closed';
    const preflight = preflightQuery.data;
    if (isLockedPeriod || !preflight) return;
    const blocking = preflight.blocking_count ?? 0;
    const warnings = preflight.warning_count ?? 0;
    if (blocking === 0 && warnings === 0) return;

    const notifyKey = `${id ?? ''}:${blocking}:${warnings}`;
    if (notifiedPreflightRef.current === notifyKey) return;
    notifiedPreflightRef.current = notifyKey;

    notify({
      title: `Pre-flight alert: ${blocking} blocking, ${warnings} warnings`,
      description: 'Review blocking items in Pre-flight Details before finalizing.',
      tone: blocking > 0 ? 'warning' : 'info',
    });
  }, [id, notify, periodStatus, preflightQuery.data]);

  const previewQuery = useQuery({
    queryKey: ['payroll-preview', previewItemId],
    enabled: Boolean(previewItemId) && canSalary,
    queryFn: () =>
      callApiRpc<PayrollPreviewResponse>('payroll_preview', { p_item_id: previewItemId }),
  });

  const invalidateAllPayroll = () => {
    void queryClient.invalidateQueries({ queryKey: ['payroll-register', id] });
    void queryClient.invalidateQueries({ queryKey: ['payroll-preflight', id] });
    void queryClient.invalidateQueries({ queryKey: ['payroll-periods'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['advance-ledger'] });
    void queryClient.invalidateQueries({ queryKey: ['employee-payroll'] });
    void queryClient.invalidateQueries({ queryKey: ['employee-timeline'] });
  };

  const draftMutation = useMutation({
    mutationFn: () => {
      if (!id) throw new Error('Missing period');
      setWorkflowError(null);
      return callApiRpc<{ items_generated: number }>('generate_draft', {
        p_period_id: id,
        p_idempotency_key: `${id}:${Date.now()}`,
      });
    },
    onSuccess: (res) => {
      notify({
        title: `Draft generated for ${res.items_generated} employees`,
        description: 'Idempotent update — no duplicate records or recoveries created.',
        tone: 'success',
      });
      invalidateAllPayroll();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Unable to generate draft.';
      setWorkflowError(msg);
      notify({
        title: 'Draft generation failed',
        description: msg,
        tone: 'danger',
      });
    },
  });

  const updatePeriodMutation = useMutation({
    mutationFn: () => {
      if (!id || !registerQuery.data) throw new Error('Missing period');
      setWorkflowError(null);
      return callApiRpc('update_payroll_period', {
        p_period_id: id,
        p_start: editStart,
        p_end: editEnd,
        p_label: editLabel.trim(),
        p_expected_version: registerQuery.data.period.row_version ?? 1,
      });
    },
    onSuccess: () => {
      notify({
        title: 'Period dates updated',
        description: 'Recompute draft or click Mark Reviewed to refresh numbers.',
        tone: 'success',
      });
      setEditOpen(false);
      invalidateAllPayroll();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Unable to update period dates.';
      setWorkflowError(msg);
      notify({ title: 'Update failed', description: msg, tone: 'danger' });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: () => {
      setWorkflowError(null);
      return callApiRpc('mark_reviewed', { p_period_id: id });
    },
    onSuccess: () => {
      notify({ title: 'Payroll marked Reviewed — ready to finalize', tone: 'success' });
      invalidateAllPayroll();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Resolve blocking issues first.';
      setWorkflowError(msg);
      invalidateAllPayroll();
      if ((preflightQuery.data?.issues?.length ?? 0) > 0) {
        setPreflightOpen(true);
      }
      notify({
        title: 'Review failed',
        description: msg,
        tone: 'danger',
      });
    },
  });

  const finalizeMutation = useMutation({
    mutationFn: () => {
      setWorkflowError(null);
      const rev = registerQuery.data?.rows[0]?.current_revision ?? 1;
      const ver = registerQuery.data?.period.row_version ?? 1;
      return callApiRpc('finalize_payroll', {
        p_period_id: id,
        p_idempotency_key: `fin:${id}:r${rev}:v${ver}`,
      });
    },
    onSuccess: () => {
      notify({ title: 'Payroll finalized and locked', tone: 'success' });
      setFinalizeOpen(false);
      invalidateAllPayroll();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Unable to finalize payroll.';
      setFinalizeOpen(false);
      setWorkflowError(msg);
      notify({
        title: 'Finalization failed',
        description: msg,
        tone: 'danger',
      });
    },
  });

  const reopenMutation = useMutation({
    mutationFn: () => {
      setWorkflowError(null);
      return callApiRpc('reopen_payroll', {
        p_period_id: id,
        p_reason: reopenReason.trim(),
        p_confirm_reverse_recoveries: true,
      });
    },
    onSuccess: () => {
      notify({ title: 'Payroll reopened as new draft revision', tone: 'info' });
      setReopenOpen(false);
      setReopenReason('');
      invalidateAllPayroll();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Unable to reopen period.';
      setWorkflowError(msg);
      notify({
        title: 'Reopen failed',
        description: msg,
        tone: 'danger',
      });
    },
  });

  const paymentMutation = useMutation({
    mutationFn: () => {
      if (!payRow) throw new Error('No item selected');
      return callApiRpc('record_payment', {
        p_payroll_item_id: payRow.payroll_item_id,
        p_amount: Number(payAmount),
        p_paid_on: payDate,
        p_method: payMethod,
        p_reference: payRef,
        p_idempotency_key: `${payRow.payroll_item_id}:${Date.now()}`,
      });
    },
    onSuccess: () => {
      notify({ title: 'Salary payment recorded', tone: 'success' });
      setPayRow(null);
      setPayAmount('');
      setPayRef('');
      invalidateAllPayroll();
    },
    onError: (err) => {
      notify({
        title: 'Payment failed',
        description: err instanceof Error ? err.message : 'Unable to record payment.',
        tone: 'danger',
      });
    },
  });

  const bulkMarkPaidMutation = useMutation({
    mutationFn: () => {
      const unpaid = (registerQuery.data?.rows ?? [])
        .filter((r) => r.outstanding_amount && Number(r.outstanding_amount) > 0)
        .map((r) => ({
          payroll_item_id: r.payroll_item_id,
          amount: r.outstanding_amount,
          reference: 'BULK-SETTLE',
        }));
      return callApiRpc<{ recorded_count: number }>('record_payments_bulk', {
        p_rows: unpaid,
        p_paid_on: todayInBusinessTZ(),
        p_method: 'bank',
        p_idempotency_key: `bulk:${id}:${Date.now()}`,
      });
    },
    onSuccess: (res) => {
      notify({ title: `Marked ${res.recorded_count} employees paid`, tone: 'success' });
      invalidateAllPayroll();
    },
    onError: (err) => {
      notify({
        title: 'Bulk payment failed',
        description: err instanceof Error ? err.message : 'All rows rolled back.',
        tone: 'danger',
      });
    },
  });

  const handleDownloadPayslip = async (itemId: string) => {
    try {
      const data = await invokeEdgeFunction<Blob | ArrayBuffer>('generate-payslip', {
        payroll_item_id: itemId,
      });
      const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `payslip-${itemId.slice(0, 8)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify({
        title: 'Payslip generation failed',
        description: err instanceof Error ? err.message : 'Unable to generate PDF payslip.',
        tone: 'danger',
      });
    }
  };

  if (registerQuery.isLoading) {
    return <Skeleton className="h-80 w-full" />;
  }

  const data = registerQuery.data;
  if (!data) {
    return <p className="text-[14px] text-text-muted">Payroll period not found.</p>;
  }

  const period = data.period;
  const isFinalized = period.status === 'finalized' || period.status === 'closed';
  const filteredRows = data.rows.filter((r) => categoryTab === 'all' || r.category === categoryTab);

  const columns: readonly DataTableColumn<PayrollRegisterRow>[] = [
    {
      key: 'code',
      header: 'Code',
      cell: (r) => <span className="font-mono text-[12px] text-text-muted">{r.employee_code}</span>,
      totalsCell: 'Totals',
    },
    {
      key: 'name',
      header: 'Employee',
      cell: (r) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="font-medium">{r.full_name}</span>
            {r.blocking_issues.length > 0 ? (
              <Badge tone="danger">{r.blocking_issues.length} blocking</Badge>
            ) : null}
          </div>
          {r.blocking_issues.length > 0 ? (
            <span className="text-[11px] text-danger">{r.blocking_issues.join(' · ')}</span>
          ) : r.warnings.length > 0 ? (
            <span className="text-[11px] text-warning">{r.warnings.join(' · ')}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'days',
      header: 'Payable',
      align: 'right',
      cell: (r) => `${r.payable_days} / ${r.scheduled_days}`,
    },
    ...(canSalary
      ? [
          {
            key: 'gross',
            header: 'Gross',
            align: 'right' as const,
            cell: (r: PayrollRegisterRow) => (r.gross ? formatINR(r.gross) : '—'),
            totalsCell: data.totals.gross ? formatINR(data.totals.gross) : '—',
          },
          {
            key: 'recovery',
            header: 'Recovery',
            align: 'right' as const,
            cell: (r: PayrollRegisterRow) => (r.recovery ? formatINR(r.recovery) : '—'),
            totalsCell: data.totals.recovery ? formatINR(data.totals.recovery) : '—',
          },
          {
            key: 'net',
            header: 'Net',
            align: 'right' as const,
            cell: (r: PayrollRegisterRow) => (
              <span className="font-semibold">{r.net ? formatINR(r.net) : '—'}</span>
            ),
            totalsCell: data.totals.net ? formatINR(data.totals.net) : '—',
          },
          {
            key: 'outstanding',
            header: 'Unpaid',
            align: 'right' as const,
            cell: (r: PayrollRegisterRow) =>
              r.outstanding_amount ? formatINR(r.outstanding_amount) : '—',
            totalsCell: data.totals.outstanding_amount
              ? formatINR(data.totals.outstanding_amount)
              : '—',
          },
        ]
      : []),
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <StatusBadge status={mapItemStatus(r.status)} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (r) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {isFinalized && Number(r.outstanding_amount ?? '0') > 0 ? (
            <PermissionGate permission="payment.record">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPayRow(r);
                  setPayAmount(r.outstanding_amount ?? '');
                }}
              >
                <CreditCard className="h-3.5 w-3.5" />
                Pay
              </Button>
            </PermissionGate>
          ) : null}
          {isFinalized ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Payslip ${r.employee_code}`}
              onClick={() => void handleDownloadPayslip(r.payroll_item_id)}
            >
              <FileDown className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const preview = previewQuery.data;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/payroll" className="inline-flex items-center gap-1.5 text-[13px] text-accent">
            <ArrowLeft className="h-4 w-4" /> Back to Payroll
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-[24px] font-semibold text-text">{period.label}</h1>
            <StatusBadge status={isFinalized ? 'final' : 'estimate'} />
          </div>
          <p className="text-[13px] text-text-muted">
            {formatDate(period.period_start)} – {formatDate(period.period_end)} · Calendar v
            {period.calendar_version}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!isFinalized ? (
            <PermissionGate permission="payroll.prepare">
              <Button
                variant="secondary"
                onClick={() => {
                  setEditLabel(period.label);
                  setEditStart(period.period_start);
                  setEditEnd(period.period_end);
                  setEditOpen(true);
                }}
              >
                <CalendarRange className="h-4 w-4" />
                Edit Dates
              </Button>
              <Button
                variant="secondary"
                isLoading={draftMutation.isPending}
                onClick={() => draftMutation.mutate()}
              >
                <Play className="h-4 w-4" />
                {data.rows.length > 0 ? 'Regenerate Draft' : 'Generate Draft'}
              </Button>
              {period.status === 'draft' || period.status === 'open' ? (
                <Button
                  variant="primary"
                  isLoading={reviewMutation.isPending}
                  onClick={() => reviewMutation.mutate()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Mark Reviewed
                </Button>
              ) : null}
            </PermissionGate>
          ) : null}

          {period.status === 'reviewed' ? (
            <PermissionGate permission="payroll.approve">
              <Button variant="danger" onClick={() => setFinalizeOpen(true)}>
                <Lock className="h-4 w-4" />
                Finalize Payroll
              </Button>
            </PermissionGate>
          ) : null}

          {isFinalized ? (
            <>
              <PermissionGate permission="payment.record">
                <Button
                  variant="primary"
                  isLoading={bulkMarkPaidMutation.isPending}
                  onClick={() => bulkMarkPaidMutation.mutate()}
                >
                  Bulk Mark Paid
                </Button>
              </PermissionGate>
              <PermissionGate permission="payroll.approve">
                <Button variant="secondary" onClick={() => setReopenOpen(true)}>
                  <RotateCcw className="h-4 w-4" />
                  Reopen
                </Button>
              </PermissionGate>
            </>
          ) : null}
        </div>
      </div>

      {/* Persistent Inline Workflow Error */}
      {workflowError ? (
        <div
          role="alert"
          className="flex flex-wrap items-start justify-between gap-3 rounded-[var(--radius-card)] border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{workflowError}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(preflightQuery.data?.issues?.length ?? 0) > 0 ? (
              <Button variant="secondary" size="sm" onClick={() => setPreflightOpen(true)}>
                View Pre-flight Details
              </Button>
            ) : null}
            {period.period_end > todayInBusinessTZ() && !isFinalized ? (
              <PermissionGate permission="payroll.prepare">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditLabel(period.label);
                    setEditStart(period.period_start);
                    setEditEnd(todayInBusinessTZ());
                    setEditOpen(true);
                  }}
                >
                  Adjust End Date to Today
                </Button>
              </PermissionGate>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Guided Period-Close Workflow (E-22) */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 pt-4 text-[12px]">
          <Badge tone={preflightQuery.data?.blocking_count === 0 ? 'success' : 'warning'}>
            1. Attendance & Rates {preflightQuery.data?.blocking_count === 0 ? 'Ready' : 'Blocked'}
          </Badge>
          {!isFinalized && preflightQuery.data ? (
            <Button variant="ghost" size="sm" onClick={() => setPreflightOpen(true)}>
              Pre-flight Details ({preflightQuery.data.blocking_count ?? 0} blocking
              {(preflightQuery.data.warning_count ?? 0) > 0
                ? `, ${preflightQuery.data.warning_count} warn`
                : ''}
              )
            </Button>
          ) : null}
          <span className="text-text-muted">→</span>
          <Badge tone={data.rows.length > 0 ? 'success' : 'neutral'}>
            2. Draft ({data.rows.length})
          </Badge>
          <span className="text-text-muted">→</span>
          <Badge tone={period.status === 'reviewed' || isFinalized ? 'success' : 'neutral'}>
            3. Reviewed
          </Badge>
          <span className="text-text-muted">→</span>
          <Badge tone={isFinalized ? 'success' : 'neutral'}>4. Finalize & Lock</Badge>
          {period.period_end > todayInBusinessTZ() && !isFinalized ? (
            <span className="ml-auto text-warning">
              Period ends {formatDate(period.period_end)} (after today): remaining future days block
              review until marked or dates are adjusted.
            </span>
          ) : null}
        </CardContent>
      </Card>

      {/* Period Locked Banner (E-22) */}
      {isFinalized ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[var(--radius-card)] border border-success/30 bg-success-soft px-4 py-3 text-[13px] text-success"
        >
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            <strong>Period locked:</strong> Snapshots are immutable and advance recoveries have been
            posted. Attendance, rates, and holidays inside this period cannot be edited unless
            reopened by an approver.
          </span>
        </div>
      ) : null}

      {/* KPIs */}
      {canSalary ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KPI
            label="Total Gross"
            value={formatINR(data.totals.gross ?? '0')}
            badge={isFinalized ? 'final' : 'estimate'}
          />
          <KPI label="Advance Recovery" value={formatINR(data.totals.recovery ?? '0')} />
          <KPI
            label="Net Payable"
            value={formatINR(data.totals.net ?? '0')}
            badge={isFinalized ? 'final' : 'estimate'}
          />
          <KPI label="Unpaid Balance" value={formatINR(data.totals.outstanding_amount ?? '0')} />
        </div>
      ) : null}

      {/* Monthly / Daily Tabs & Grid */}
      <Tabs value={categoryTab} onValueChange={(v) => setCategoryTab(v as typeof categoryTab)}>
        <TabsList>
          <TabsTrigger value="all">All ({data.rows.length})</TabsTrigger>
          <TabsTrigger value="monthly">
            Monthly ({data.rows.filter((r) => r.category === 'monthly').length})
          </TabsTrigger>
          <TabsTrigger value="daily">
            Daily Wage ({data.rows.filter((r) => r.category === 'daily').length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value={categoryTab}>
          <DataTable
            columns={columns}
            rows={filteredRows}
            getRowKey={(r) => r.payroll_item_id}
            showTotalsRow
            emptyMessage="Generate a draft to populate employee payroll rows."
            onRowClick={(r) => {
              if (canSalary) setPreviewItemId(r.payroll_item_id);
            }}
          />
        </TabsContent>
      </Tabs>

      {/* Finalize ConfirmDialog */}
      <ConfirmDialog
        open={finalizeOpen}
        onOpenChange={setFinalizeOpen}
        title={`Finalize Payroll — ${period.label}`}
        description="Finalizing locks attendance and rate snapshots, posts FIFO advance recoveries atomically, and requires MFA (AAL2)."
        entityLabel={`${period.label} — ${data.rows.length} employees`}
        amountLabel={`Net: ${formatINR(data.totals.net ?? '0')} (Gross: ${formatINR(data.totals.gross ?? '0')})`}
        confirmLabel="Finalize & Lock Payroll"
        isSubmitting={finalizeMutation.isPending}
        onConfirm={() => finalizeMutation.mutate()}
      />

      {/* Reopen Dialog */}
      <Dialog open={reopenOpen} onOpenChange={setReopenOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reopen Payroll — {period.label}</DialogTitle>
            <DialogDescription>
              Creates revision n+1 as draft and posts explicit reversal rows for advance recoveries.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4">
            <Textarea
              label="Reason (required & audited)"
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setReopenOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!reopenReason.trim()}
              isLoading={reopenMutation.isPending}
              onClick={() => reopenMutation.mutate()}
            >
              Confirm Reopen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Record Payment Dialog */}
      <Dialog
        open={Boolean(payRow)}
        onOpenChange={(open) => {
          if (!open) setPayRow(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Payment — {payRow?.full_name}</DialogTitle>
            <DialogDescription>
              Outstanding: {formatINR(payRow?.outstanding_amount ?? '0')}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Input
              label="Amount (INR)"
              prefixNode={<span className="font-mono text-[13px]">₹</span>}
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
            <DatePicker label="Paid On (IST)" value={payDate} onChange={setPayDate} />
            <Select
              label="Method"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as 'cash' | 'bank' | 'upi')}
              options={[
                { value: 'bank', label: 'Bank Transfer' },
                { value: 'upi', label: 'UPI' },
                { value: 'cash', label: 'Cash' },
              ]}
            />
            <Input
              label="Payment Reference / UTR"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setPayRow(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!payAmount || Number(payAmount) <= 0}
              isLoading={paymentMutation.isPending}
              onClick={() => paymentMutation.mutate()}
            >
              Record Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Calculation Breakdown Drawer (E-19) */}
      <Drawer
        open={Boolean(previewItemId)}
        onOpenChange={(open) => {
          if (!open) setPreviewItemId(null);
        }}
      >
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>
              Breakdown — {preview?.full_name ?? ''} ({preview?.employee_code ?? ''})
            </DrawerTitle>
            <DrawerDescription>
              Revision r{preview?.current_revision ?? 1} · {preview?.payable_days ?? '0'} /{' '}
              {preview?.scheduled_days ?? 0} days
            </DrawerDescription>
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-4">
            {preview ? (
              <>
                <div className="grid grid-cols-3 gap-3 rounded-[var(--radius-card)] border border-border bg-surface-subtle p-3">
                  <div>
                    <div className="text-[11px] text-text-muted">Gross</div>
                    <div className="num font-semibold">{formatINR(preview.gross)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-text-muted">Recovery</div>
                    <div className="num font-semibold">{formatINR(preview.recovery)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-text-muted">Net</div>
                    <div className="num font-semibold text-accent">{formatINR(preview.net)}</div>
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-[14px] font-semibold">Rate Segments</h3>
                  <div className="flex flex-col gap-2">
                    {preview.calc_snapshot.segments.map((seg, i) => (
                      <div
                        key={i}
                        className="rounded-[var(--radius-badge)] border border-border p-3 text-[12px]"
                      >
                        <div className="font-medium">
                          {seg.category.toUpperCase()} · {formatINR(seg.rate)}
                        </div>
                        <div className="text-text-muted">
                          {formatDate(seg.seg_start)} – {formatDate(seg.seg_end)} ·{' '}
                          {seg.payable_days} payable days
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-[14px] font-semibold">Daily Attendance Breakdown</h3>
                  <div className="max-h-64 overflow-y-auto rounded-[var(--radius-badge)] border border-border">
                    <table className="w-full text-left text-[12px]">
                      <thead className="border-b border-border bg-surface-subtle text-text-muted">
                        <tr>
                          <th className="px-2.5 py-1.5">Date</th>
                          <th className="px-2.5 py-1.5">Day Type</th>
                          <th className="px-2.5 py-1.5">Status</th>
                          <th className="px-2.5 py-1.5 text-right">Factor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {preview.calc_snapshot.days.map((d) => (
                          <tr key={d.work_date}>
                            <td className="px-2.5 py-1.5 font-mono">{formatDate(d.work_date)}</td>
                            <td className="px-2.5 py-1.5 text-text-muted">
                              {d.is_scheduled ? 'Scheduled' : 'Off / Holiday'}
                            </td>
                            <td className="px-2.5 py-1.5 capitalize">
                              {d.status.replace('_', ' ')}
                            </td>
                            <td className="num px-2.5 py-1.5 text-right">{d.factor}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <Skeleton className="h-40 w-full" />
            )}
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {/* Edit Un-finalized Period Dates Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Payroll Period Dates</DialogTitle>
            <DialogDescription>
              Adjust start/end date or label before finalization. Moving to reviewed status will
              require regenerating or re-reviewing the draft.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Input
              label="Period Label"
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
            />
            <DatePicker label="Period Start (IST)" value={editStart} onChange={setEditStart} />
            <DatePicker label="Period End (IST)" value={editEnd} onChange={setEditEnd} />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!editLabel.trim() || !editStart || !editEnd || editEnd < editStart}
              isLoading={updatePeriodMutation.isPending}
              onClick={() => updatePeriodMutation.mutate()}
            >
              Save Period Dates
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pre-flight Checklist Popup (E-18) */}
      <Dialog open={preflightOpen} onOpenChange={setPreflightOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Pre-flight Checklist — {period.label}</DialogTitle>
            <DialogDescription>
              {preflightQuery.data?.blocking_count ?? 0} blocking ·{' '}
              {preflightQuery.data?.warning_count ?? 0} warnings
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
            {(preflightQuery.data?.issues?.length ?? 0) === 0 ? (
              <p className="text-[13px] text-success">
                All pre-flight checks passed. Ready for review and finalization.
              </p>
            ) : (
              (preflightQuery.data?.issues ?? []).map((issue, idx) => (
                <div
                  key={`${issue.type}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-badge)] border border-border px-3 py-2 text-[13px]"
                >
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className={
                        issue.severity === 'blocking'
                          ? 'h-4 w-4 shrink-0 text-danger'
                          : 'h-4 w-4 shrink-0 text-warning'
                      }
                    />
                    <span>{issue.message}</span>
                  </div>
                  <Link
                    to={issue.link}
                    onClick={() => setPreflightOpen(false)}
                    className="shrink-0 text-[12px] font-medium text-accent hover:underline"
                  >
                    Fix
                  </Link>
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            {period.period_end > todayInBusinessTZ() && !isFinalized ? (
              <PermissionGate permission="payroll.prepare">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPreflightOpen(false);
                    setEditLabel(period.label);
                    setEditStart(period.period_start);
                    setEditEnd(todayInBusinessTZ());
                    setEditOpen(true);
                  }}
                >
                  Adjust End Date to Today
                </Button>
              </PermissionGate>
            ) : null}
            <Button variant="primary" onClick={() => setPreflightOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
