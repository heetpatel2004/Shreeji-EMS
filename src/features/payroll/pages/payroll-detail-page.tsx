import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileDown,
  Lock,
  Play,
  RotateCcw,
} from 'lucide-react';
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

  const previewQuery = useQuery({
    queryKey: ['payroll-preview', previewItemId],
    enabled: Boolean(previewItemId) && canSalary,
    queryFn: () =>
      callApiRpc<PayrollPreviewResponse>('payroll_preview', { p_item_id: previewItemId }),
  });

  const draftMutation = useMutation({
    mutationFn: () => {
      if (!id) throw new Error('Missing period');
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
      void queryClient.invalidateQueries({ queryKey: ['payroll-register', id] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-preflight', id] });
    },
    onError: (err) => {
      notify({
        title: 'Draft generation failed',
        description: err instanceof Error ? err.message : 'Unable to generate draft.',
        tone: 'danger',
      });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: () => callApiRpc('mark_reviewed', { p_period_id: id }),
    onSuccess: () => {
      notify({ title: 'Payroll marked Reviewed', tone: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['payroll-register', id] });
    },
    onError: (err) => {
      notify({
        title: 'Review failed',
        description: err instanceof Error ? err.message : 'Resolve blocking issues first.',
        tone: 'danger',
      });
    },
  });

  const finalizeMutation = useMutation({
    mutationFn: () =>
      callApiRpc('finalize_payroll', {
        p_period_id: id,
        p_idempotency_key: `fin:${id}`,
      }),
    onSuccess: () => {
      notify({ title: 'Payroll finalized and locked', tone: 'success' });
      setFinalizeOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['payroll-register', id] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-periods'] });
    },
    onError: (err) => {
      notify({
        title: 'Finalization failed',
        description: err instanceof Error ? err.message : 'Unable to finalize payroll.',
        tone: 'danger',
      });
    },
  });

  const reopenMutation = useMutation({
    mutationFn: () =>
      callApiRpc('reopen_payroll', {
        p_period_id: id,
        p_reason: reopenReason.trim(),
        p_confirm_reverse_recoveries: true,
      }),
    onSuccess: () => {
      notify({ title: 'Payroll reopened as new draft revision', tone: 'info' });
      setReopenOpen(false);
      setReopenReason('');
      void queryClient.invalidateQueries({ queryKey: ['payroll-register', id] });
    },
    onError: (err) => {
      notify({
        title: 'Reopen failed',
        description: err instanceof Error ? err.message : 'Unable to reopen period.',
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
      void queryClient.invalidateQueries({ queryKey: ['payroll-register', id] });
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
      void queryClient.invalidateQueries({ queryKey: ['payroll-register', id] });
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
    } catch {
      notify({ title: 'Payslip generation failed', tone: 'danger' });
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
        <div className="flex items-center gap-2">
          <span className="font-medium">{r.full_name}</span>
          {r.blocking_issues.length > 0 ? (
            <Badge tone="danger">{r.blocking_issues.length} blocking</Badge>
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
                isLoading={draftMutation.isPending}
                onClick={() => draftMutation.mutate()}
              >
                <Play className="h-4 w-4" />
                {data.rows.length > 0 ? 'Regenerate Draft' : 'Generate Draft'}
              </Button>
              {period.status === 'draft' ? (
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

      {/* Pre-flight Checklist (E-18) */}
      {!isFinalized && preflightQuery.data ? (
        <Card>
          <CardHeader>
            <CardTitle>Step 1: Pre-flight Checklist (E-18)</CardTitle>
            <CardDescription>
              {preflightQuery.data.blocking_count} blocking · {preflightQuery.data.warning_count}{' '}
              warnings
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {preflightQuery.data.issues.length === 0 ? (
              <p className="text-[13px] text-success">
                All pre-flight checks passed. Ready for review and finalization.
              </p>
            ) : (
              preflightQuery.data.issues.slice(0, 10).map((issue, idx) => (
                <div
                  key={`${issue.type}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-badge)] border border-border px-3 py-2 text-[13px]"
                >
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className={
                        issue.severity === 'blocking'
                          ? 'h-4 w-4 text-danger'
                          : 'h-4 w-4 text-warning'
                      }
                    />
                    <span>{issue.message}</span>
                  </div>
                  <Link
                    to={issue.link}
                    className="text-[12px] font-medium text-accent hover:underline"
                  >
                    Fix
                  </Link>
                </div>
              ))
            )}
          </CardContent>
        </Card>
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
              </>
            ) : (
              <Skeleton className="h-40 w-full" />
            )}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
