import {
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileDown,
  FileText,
  History,
  Plus,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatInTimeZone } from 'date-fns-tz';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  useToast,
  type DataTableColumn,
  type StatusVariant,
} from '@/components/ui';
import type { AdvanceLedgerResponse, AdvanceLedgerRow } from '@/features/advances/types';
import { useAuth } from '@/features/auth';
import type {
  EmployeeAdvancePlan,
  EmployeeAttendanceDay,
  EmployeeAttendanceMonthResponse,
  EmployeeDocumentItem,
  EmployeePayrollHistoryItem,
  EmployeeTimelineItem,
} from '@/features/employees/types';
import { callApiRpc, invokeEdgeFunction } from '@/lib/api-rpc';
import { BUSINESS_TIMEZONE, todayInBusinessTZ } from '@/lib/dates';
import { formatDate, formatINR } from '@/lib/format';
import { getSupabaseClient } from '@/lib/supabase';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function dayStatusBadge(day: EmployeeAttendanceDay): {
  label: string;
  classes: string;
} {
  if (!day.in_employment) {
    return { label: '—', classes: 'border-border/50 bg-bg text-text-muted opacity-50' };
  }
  if (day.status === 'present') {
    return {
      label: 'P · Present',
      classes: 'border-success/40 bg-success-soft text-success',
    };
  }
  if (day.status === 'half_day') {
    return {
      label: 'H · Half',
      classes: 'border-warning/40 bg-warning-soft text-warning',
    };
  }
  if (day.status === 'absent') {
    return {
      label: 'A · Absent',
      classes: 'border-danger/40 bg-danger-soft text-danger',
    };
  }
  if (!day.is_scheduled) {
    return {
      label: day.holiday_name ? `Off · ${day.holiday_name}` : 'Off',
      classes: 'border-border bg-surface-subtle text-text-muted',
    };
  }
  return {
    label: 'U · Unmarked',
    classes: 'border-border bg-surface text-text-muted',
  };
}

export function EmployeeAttendanceTab({ employeeId }: { employeeId: string }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { hasPerm } = useAuth();
  const canWrite = hasPerm('attendance.write');
  const today = todayInBusinessTZ();

  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [editDay, setEditDay] = useState<EmployeeAttendanceDay | null>(null);
  const [editStatus, setEditStatus] = useState<'present' | 'half_day' | 'absent'>('present');
  const [editReason, setEditReason] = useState('');

  const monthQuery = useQuery({
    queryKey: ['employee-attendance', employeeId, month],
    queryFn: () =>
      callApiRpc<EmployeeAttendanceMonthResponse>('employee_attendance_month', {
        p_employee_id: employeeId,
        p_month: month,
      }),
  });

  const correctMutation = useMutation({
    mutationFn: async () => {
      if (!editDay) throw new Error('No date selected');
      if (editDay.attendance_id) {
        return callApiRpc('correct_attendance', {
          p_id: editDay.attendance_id,
          p_status: editStatus,
          p_reason: editReason.trim(),
          p_expected_version: editDay.row_version,
        });
      }
      return callApiRpc('save_attendance', {
        p_work_date: editDay.work_date,
        p_rows: [{ employee_id: employeeId, status: editStatus, expected_version: 0 }],
        p_confirm_holiday: !editDay.is_scheduled,
        p_holiday_reason: !editDay.is_scheduled ? editReason.trim() : null,
      });
    },
    onSuccess: () => {
      notify({ title: 'Attendance updated', tone: 'success' });
      setEditDay(null);
      setEditReason('');
      void queryClient.invalidateQueries({ queryKey: ['employee-attendance', employeeId] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-grid'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-preflight'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-register'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-periods'] });
      void queryClient.invalidateQueries({ queryKey: ['report-run'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-payroll', employeeId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-timeline', employeeId] });
    },
    onError: (err) => {
      notify({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update attendance.',
        tone: 'danger',
      });
    },
  });

  if (monthQuery.isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }

  const data = monthQuery.data;
  const days = data?.days ?? [];
  const firstWeekday = days[0]?.weekday ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <StatusBadge
            status="present"
            labelOverride={`Present: ${data?.summary.present_count ?? 0}`}
          />
          <StatusBadge
            status="half-day"
            labelOverride={`Half-day: ${data?.summary.half_day_count ?? 0}`}
          />
          <StatusBadge
            status="absent"
            labelOverride={`Absent: ${data?.summary.absent_count ?? 0}`}
          />
          <Badge tone="neutral">
            Unmarked scheduled: {data?.summary.unmarked_scheduled_count ?? 0}
          </Badge>
          <Badge tone="accent">Payable: {data?.summary.payable_days ?? '0.00'} d</Badge>
        </div>

        <div className="flex items-center gap-2">
          <input
            aria-label="Select attendance month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-9 rounded-[var(--radius-input)] border border-border bg-surface px-3 font-mono text-[13px] text-text"
          />
          <Link to="/attendance/daily">
            <Button variant="secondary" size="sm">
              Daily Grid
            </Button>
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Attendance Heat-Map — {month}</CardTitle>
          <CardDescription>
            Color and label reflect daily attendance factor.{' '}
            {canWrite ? 'Click any date up to today to mark or correct.' : ''}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-7 gap-1.5 text-center text-[12px] font-medium text-text-muted">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1.5">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`pad-${i}`} className="h-20 rounded-[var(--radius-badge)]" />
            ))}
            {days.map((day) => {
              const style = dayStatusBadge(day);
              const editable = canWrite && day.in_employment && day.work_date <= today;
              return (
                <button
                  key={day.work_date}
                  type="button"
                  disabled={!editable}
                  onClick={() => {
                    if (!editable) return;
                    setEditDay(day);
                    setEditStatus(day.status === 'unmarked' ? 'present' : day.status);
                    setEditReason(day.override_reason ?? '');
                  }}
                  className={cn(
                    'flex h-20 flex-col justify-between rounded-[var(--radius-badge)] border p-2 text-left text-[11px] transition-colors',
                    style.classes,
                    editable ? 'cursor-pointer hover:border-accent' : 'cursor-default',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="num font-mono text-[12px] font-semibold">
                      {day.work_date.slice(-2)}
                    </span>
                    {day.on_off_day && day.attendance_id ? (
                      <Badge tone="warning" className="px-1 text-[9px]">
                        Override
                      </Badge>
                    ) : null}
                  </div>
                  <span className="truncate font-medium">{style.label}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(editDay)}
        onOpenChange={(open) => {
          if (!open) setEditDay(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editDay?.attendance_id ? 'Correct Attendance' : 'Mark Attendance'} —{' '}
              {editDay ? formatDate(editDay.work_date) : ''}
            </DialogTitle>
            <DialogDescription>
              {editDay && !editDay.is_scheduled
                ? `${editDay.holiday_name ?? 'Weekly Off'} — marking requires an audited reason.`
                : 'Changes are audited and checked against finalized payroll locks.'}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Select
              label="Status"
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as typeof editStatus)}
              options={[
                { value: 'present', label: 'Present (1.0 day)' },
                { value: 'half_day', label: 'Half-day (0.5 day)' },
                { value: 'absent', label: 'Absent (0.0 day)' },
              ]}
            />
            {editDay?.attendance_id || (editDay && !editDay.is_scheduled) ? (
              <Textarea
                label="Reason (required & audited)"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="e.g. Verified biometric register"
              />
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEditDay(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={
                Boolean(editDay?.attendance_id || (editDay && !editDay.is_scheduled)) &&
                !editReason.trim()
              }
              isLoading={correctMutation.isPending}
              onClick={() => correctMutation.mutate()}
            >
              Save Attendance
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function EmployeeAdvancesTab({ employeeId }: { employeeId: string }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [planOpen, setPlanOpen] = useState(false);
  const [installment, setInstallment] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(() => todayInBusinessTZ());
  const [planReason, setPlanReason] = useState('');

  const ledgerQuery = useQuery({
    queryKey: ['employee-advances', employeeId],
    queryFn: () =>
      callApiRpc<AdvanceLedgerResponse>('advance_ledger', {
        p_filters: { employee_id: employeeId },
        p_page: 1,
        p_page_size: 100,
      }),
  });

  const planQuery = useQuery({
    queryKey: ['employee-advance-plan', employeeId],
    queryFn: () =>
      callApiRpc<EmployeeAdvancePlan | null>('employee_advance_plan', {
        p_employee_id: employeeId,
      }),
  });

  const planMutation = useMutation({
    mutationFn: () =>
      callApiRpc('set_advance_plan', {
        p_employee_id: employeeId,
        p_installment_amount: Number(installment),
        p_effective_from: effectiveFrom,
        p_reason: planReason.trim(),
      }),
    onSuccess: () => {
      notify({ title: 'Installment plan saved', tone: 'success' });
      setPlanOpen(false);
      setPlanReason('');
      void queryClient.invalidateQueries({ queryKey: ['employee-advance-plan', employeeId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => {
      notify({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save installment plan.',
        tone: 'danger',
      });
    },
  });

  const columns: readonly DataTableColumn<AdvanceLedgerRow>[] = [
    {
      key: 'ref',
      header: 'Reference',
      cell: (r) => (
        <Link
          to={`/advances/${r.id}`}
          className="font-mono text-[12px] text-accent hover:underline"
        >
          {r.reference}
        </Link>
      ),
    },
    {
      key: 'date',
      header: 'Requested',
      cell: (r) => formatDate(r.requested_on),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <Badge tone={r.status === 'disbursed' ? 'success' : 'warning'}>{r.status}</Badge>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      cell: (r) => formatINR(r.amount),
    },
    {
      key: 'recovered',
      header: 'Recovered',
      align: 'right',
      cell: (r) => formatINR(r.recovered),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      cell: (r) => <span className="font-semibold">{formatINR(r.outstanding)}</span>,
    },
  ];

  const plan = planQuery.data;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div>
            <CardTitle>Monthly Recovery Installment Plan (E-07)</CardTitle>
            <CardDescription>
              {plan
                ? `Capped at ${formatINR(plan.installment_amount)} / month starting ${formatDate(plan.effective_from)}`
                : 'Default policy: recovers up to full disbursed balance against gross pay.'}
            </CardDescription>
          </div>
          <PermissionGate permission="advances.approve">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setInstallment(plan?.installment_amount ?? '');
                setEffectiveFrom(plan?.effective_from ?? todayInBusinessTZ());
                setPlanOpen(true);
              }}
            >
              <Edit3 className="h-3.5 w-3.5" />
              {plan ? 'Update Plan' : 'Set Installment Plan'}
            </Button>
          </PermissionGate>
        </CardHeader>
      </Card>

      <DataTable
        columns={columns}
        rows={ledgerQuery.data?.rows ?? []}
        getRowKey={(r) => r.id}
        isLoading={ledgerQuery.isLoading}
        emptyMessage="No advances recorded for this employee."
      />

      <Dialog open={planOpen} onOpenChange={setPlanOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Advance Installment Plan</DialogTitle>
            <DialogDescription>
              Limits monthly FIFO recovery deduction during payroll generation.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Input
              label="Monthly Installment (INR)"
              prefixNode={<span className="font-mono text-[13px]">₹</span>}
              value={installment}
              onChange={(e) => setInstallment(e.target.value)}
            />
            <DatePicker
              label="Effective From (IST)"
              value={effectiveFrom}
              onChange={setEffectiveFrom}
            />
            <Textarea
              label="Reason (required)"
              value={planReason}
              onChange={(e) => setPlanReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setPlanOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!installment || Number(installment) <= 0 || !planReason.trim()}
              isLoading={planMutation.isPending}
              onClick={() => planMutation.mutate()}
            >
              Save Plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function mapPayrollItemBadge(status: string): StatusVariant {
  if (status === 'paid') return 'paid';
  if (status === 'partially_paid') return 'partially-paid';
  if (status === 'finalized') return 'finalized';
  if (status === 'reviewed') return 'reviewed';
  return 'draft';
}

export function EmployeePayrollTab({ employeeId }: { employeeId: string }) {
  const { notify } = useToast();
  const { hasPerm } = useAuth();
  const canSalary = hasPerm('salary.view');

  const payrollQuery = useQuery({
    queryKey: ['employee-payroll', employeeId],
    queryFn: () =>
      callApiRpc<EmployeePayrollHistoryItem[]>('employee_payroll_history', {
        p_employee_id: employeeId,
      }),
  });

  const handlePayslip = async (itemId: string, label: string) => {
    try {
      const data = await invokeEdgeFunction<Blob | ArrayBuffer>('generate-payslip', {
        payroll_item_id: itemId,
      });
      const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `payslip-${label}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify({
        title: 'Payslip failed',
        description: err instanceof Error ? err.message : 'Unable to generate payslip.',
        tone: 'danger',
      });
    }
  };

  const columns: readonly DataTableColumn<EmployeePayrollHistoryItem>[] = [
    {
      key: 'period',
      header: 'Period',
      cell: (r) => (
        <Link
          to={`/payroll/${r.period_id}`}
          className="font-mono font-medium text-accent hover:underline"
        >
          {r.period_label}
        </Link>
      ),
    },
    {
      key: 'days',
      header: 'Payable Days',
      align: 'right',
      cell: (r) => `${r.payable_days} / ${r.scheduled_days}`,
    },
    ...(canSalary
      ? [
          {
            key: 'gross',
            header: 'Gross',
            align: 'right' as const,
            cell: (r: EmployeePayrollHistoryItem) => (r.gross ? formatINR(r.gross) : '—'),
          },
          {
            key: 'net',
            header: 'Net',
            align: 'right' as const,
            cell: (r: EmployeePayrollHistoryItem) =>
              r.net ? <span className="font-semibold">{formatINR(r.net)}</span> : '—',
          },
          {
            key: 'paid',
            header: 'Paid',
            align: 'right' as const,
            cell: (r: EmployeePayrollHistoryItem) =>
              r.paid_amount ? formatINR(r.paid_amount) : '—',
          },
        ]
      : []),
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <StatusBadge status={mapPayrollItemBadge(r.item_status)} />,
    },
    {
      key: 'payslip',
      header: 'Payslip',
      cell: (r) =>
        r.finalized_at ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handlePayslip(r.payroll_item_id, r.period_label)}
          >
            <FileDown className="h-3.5 w-3.5" />
            PDF
          </Button>
        ) : (
          <span className="text-[12px] text-text-muted">Draft</span>
        ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={payrollQuery.data ?? []}
      getRowKey={(r) => r.payroll_item_id}
      isLoading={payrollQuery.isLoading}
      emptyMessage="No payroll periods include this employee yet."
    />
  );
}

export function EmployeeDocumentsTab({ employeeId }: { employeeId: string }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [docType, setDocType] = useState('ID Proof');
  const [file, setFile] = useState<File | null>(null);

  const docsQuery = useQuery({
    queryKey: ['employee-documents', employeeId],
    queryFn: () =>
      callApiRpc<EmployeeDocumentItem[]>('employee_documents_list', {
        p_employee_id: employeeId,
      }),
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Select a PDF, JPG, or PNG file.');
      const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
      if (!allowed.includes(file.type)) {
        throw new Error('Only PDF, JPG, or PNG files are allowed.');
      }
      if (file.size > 5 * 1024 * 1024) {
        throw new Error('File must be 5 MB or smaller.');
      }
      const client = getSupabaseClient();
      if (!client) throw new Error('Storage client unavailable.');

      const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
      const path = `${employeeId}/${Date.now()}-${docType.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${ext}`;
      const { error: uploadErr } = await client.storage
        .from('employee-documents')
        .upload(path, file, { upsert: false, contentType: file.type });

      if (uploadErr) {
        throw new Error(uploadErr.message);
      }

      return callApiRpc('add_employee_document', {
        p_employee_id: employeeId,
        p_doc_type: docType,
        p_storage_path: path,
      });
    },
    onSuccess: () => {
      notify({ title: 'Document uploaded', tone: 'success' });
      setUploadOpen(false);
      setFile(null);
      void queryClient.invalidateQueries({ queryKey: ['employee-documents', employeeId] });
      void queryClient.invalidateQueries({ queryKey: ['employee-timeline', employeeId] });
    },
    onError: (err) => {
      notify({
        title: 'Upload failed',
        description: err instanceof Error ? err.message : 'Unable to upload document.',
        tone: 'danger',
      });
    },
  });

  const handleOpenDocument = async (storagePath: string) => {
    const client = getSupabaseClient();
    if (!client) return;
    const { data, error } = await client.storage
      .from('employee-documents')
      .createSignedUrl(storagePath, 60);
    if (error || !data?.signedUrl) {
      notify({
        title: 'Unable to open document',
        description: error?.message ?? 'Signed URL generation failed.',
        tone: 'danger',
      });
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[16px] font-semibold">Private Document Vault (E-05)</h2>
        <PermissionGate permission="employees.write">
          <Button variant="primary" size="sm" onClick={() => setUploadOpen(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Upload Document
          </Button>
        </PermissionGate>
      </div>

      {docsQuery.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : (docsQuery.data ?? []).length === 0 ? (
        <Card className="p-8 text-center text-[13px] text-text-muted">
          No documents uploaded yet.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(docsQuery.data ?? []).map((doc) => (
            <Card key={doc.id}>
              <CardContent className="flex items-center justify-between gap-3 pt-4">
                <div className="flex items-center gap-3">
                  <FileText className="h-5 w-5 text-accent" strokeWidth={1.5} />
                  <div>
                    <div className="font-medium text-text">{doc.doc_type}</div>
                    <div className="text-[12px] text-text-muted">
                      {formatInTimeZone(
                        new Date(doc.created_at),
                        BUSINESS_TIMEZONE,
                        'dd MMM yyyy, HH:mm',
                      )}{' '}
                      IST
                    </div>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleOpenDocument(doc.storage_path)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Open
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload Employee Document</DialogTitle>
            <DialogDescription>
              Stored in private storage with 60-second signed access URLs (PDF/JPG/PNG, max 5 MB).
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Input
              label="Document Type"
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              placeholder="e.g. Aadhaar / ID Proof, Joining Letter"
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="emp-doc-upload" className="text-[13px] font-medium text-text">
                File
              </label>
              <input
                id="emp-doc-upload"
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="text-[13px] text-text-muted"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!file || !docType.trim()}
              isLoading={uploadMutation.isPending}
              onClick={() => uploadMutation.mutate()}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function EmployeeTimelineTab({ employeeId }: { employeeId: string }) {
  const timelineQuery = useQuery({
    queryKey: ['employee-timeline', employeeId],
    queryFn: () =>
      callApiRpc<EmployeeTimelineItem[]>('employee_timeline', {
        p_employee_id: employeeId,
      }),
  });

  if (timelineQuery.isLoading) {
    return <Skeleton className="h-48 w-full" />;
  }

  const events = timelineQuery.data ?? [];
  if (events.length === 0) {
    return (
      <Card className="p-8 text-center text-[13px] text-text-muted">No activity recorded yet.</Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-accent" />
          <CardTitle>Activity Timeline (E-13)</CardTitle>
        </div>
        <CardDescription>
          Chronological record of profile, attendance, advance, and payroll updates.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {events.map((evt, idx) => (
          <div
            key={`${evt.kind}-${evt.occurred_at}-${idx}`}
            className="flex items-start justify-between gap-4 border-b border-border pb-3 last:border-b-0 last:pb-0"
          >
            <div className="flex items-start gap-2.5">
              {evt.kind.startsWith('attendance') ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              ) : (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              )}
              <div>
                <div className="text-[13px] font-medium text-text">{evt.summary}</div>
                {evt.detail ? (
                  <div className="text-[12px] text-text-muted">{evt.detail}</div>
                ) : null}
              </div>
            </div>
            <span className="shrink-0 font-mono text-[11px] text-text-muted">
              {formatInTimeZone(new Date(evt.occurred_at), BUSINESS_TIMEZONE, 'dd MMM yyyy, HH:mm')}{' '}
              IST
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
