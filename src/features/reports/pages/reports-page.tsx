import { Download } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  CardContent,
  DataTable,
  DatePicker,
  Input,
  PageHeader,
  PermissionGate,
  Select,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { callApiRpc, invokeEdgeFunction } from '@/lib/api-rpc';
import { exportSanitize } from '@/lib/csv';
import { todayInBusinessTZ } from '@/lib/dates';

type ReportRow = Record<string, unknown>;

function formatCell(val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  return JSON.stringify(val);
}

interface ReportRunResponse {
  report?: string;
  generated_at_ist?: string;
  rows: ReportRow[];
  totals?: Record<string, unknown>;
}

interface ReportPreset {
  id: string;
  name: string;
  filters: Record<string, string>;
}

const HIDDEN_KEYS = new Set(['employee_id']);

const ATTENDANCE_COLUMN_ORDER: readonly string[] = [
  'category',
  'employee_code',
  'full_name',
  'payable_days',
  'present_count',
  'absent_count',
  'half_day_count',
  'missing_count',
  'holiday_override_count',
];

const COLUMN_HEADERS: Readonly<Record<string, string>> = {
  category: 'Category',
  employee_code: 'Employee Code',
  full_name: 'Full Name',
  payable_days: 'Payable Days',
  present_count: 'Present Days',
  absent_count: 'Absent Days',
  half_day_count: 'Half Days',
  missing_count: 'Missing Day Count',
  holiday_override_count: 'Holiday Adjustments',
};

function getOrderedVisibleKeys(reportKey: string, rows: readonly ReportRow[]): string[] {
  const rawKeys = rows[0]
    ? Object.keys(rows[0]).filter((k) => !HIDDEN_KEYS.has(k))
    : reportKey === 'attendance_consolidated'
      ? [...ATTENDANCE_COLUMN_ORDER]
      : ['employee_code', 'full_name'];

  if (reportKey !== 'attendance_consolidated') {
    return rawKeys;
  }

  return [...rawKeys].sort((a, b) => {
    const idxA = ATTENDANCE_COLUMN_ORDER.indexOf(a);
    const idxB = ATTENDANCE_COLUMN_ORDER.indexOf(b);
    const rankA = idxA === -1 ? ATTENDANCE_COLUMN_ORDER.length : idxA;
    const rankB = idxB === -1 ? ATTENDANCE_COLUMN_ORDER.length : idxB;
    return rankA - rankB;
  });
}

function getColumnHeader(key: string): string {
  return COLUMN_HEADERS[key] ?? key.replaceAll('_', ' ');
}

const REPORT_OPTIONS = [
  { value: 'attendance_consolidated', label: 'Employee Attendance Report' },
  { value: 'payroll_register', label: 'Employee Salary Sheet' },
  { value: 'unpaid_salary', label: 'Pending Salary Payments' },
  { value: 'salary_payments', label: 'Paid Salaries History' },
  { value: 'advance_ledger', label: 'Employee Advances & Balance' },
  { value: 'payroll_cost_by_category', label: 'Salary Cost (Monthly vs Daily)' },
] as const;

export function ReportsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const today = todayInBusinessTZ();

  const [reportKey, setReportKey] = useState<string>('attendance_consolidated');
  const [dateFrom, setDateFrom] = useState(() => `${today.slice(0, 7)}-01`);
  const [dateTo, setDateTo] = useState(today);
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [presetName, setPresetName] = useState('');

  const reportQuery = useQuery({
    queryKey: ['report-run', reportKey, dateFrom, dateTo, category, q],
    queryFn: () =>
      callApiRpc<ReportRunResponse>('report_run', {
        p_report: reportKey,
        p_filters: { date_from: dateFrom, date_to: dateTo, category, q },
        p_page: 1,
        p_page_size: 50,
      }),
  });

  const presetsQuery = useQuery({
    queryKey: ['report-presets', reportKey],
    queryFn: () => callApiRpc<ReportPreset[]>('list_report_presets', { p_report_key: reportKey }),
  });

  const savePresetMutation = useMutation({
    mutationFn: () =>
      callApiRpc('save_report_preset', {
        p_report_key: reportKey,
        p_name: presetName.trim(),
        p_filters: { date_from: dateFrom, date_to: dateTo, category, q },
      }),
    onSuccess: () => {
      notify({ title: 'Filter preset saved', tone: 'success' });
      setPresetName('');
      void queryClient.invalidateQueries({ queryKey: ['report-presets', reportKey] });
    },
  });

  const handleExportCsv = async () => {
    try {
      const data = await invokeEdgeFunction<Blob | string>('export-report', {
        report: reportKey,
        filters: { date_from: dateFrom, date_to: dateTo, category, q },
      });
      const blob =
        data instanceof Blob ? data : new Blob([String(data)], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportKey}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    } catch {
      // Fallback sanitized client CSV if Edge Function isn't deployed yet
    }
    const rows = reportQuery.data?.rows ?? [];
    const visibleKeys = getOrderedVisibleKeys(reportKey, rows);
    const csv = [
      visibleKeys.map((k) => exportSanitize(getColumnHeader(k))).join(','),
      ...rows.map((r) =>
        visibleKeys
          .map((k) => `"${exportSanitize(r[k] as string).replaceAll('"', '""')}"`)
          .join(','),
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${reportKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const rows = reportQuery.data?.rows ?? [];
  const keys = getOrderedVisibleKeys(reportKey, rows);
  const columns: readonly DataTableColumn<ReportRow>[] = keys.map((key) => ({
    key,
    header: getColumnHeader(key),
    align: 'center',
    cell: (row) => formatCell(row[key]),
    totalsCell:
      reportQuery.data?.totals && key in reportQuery.data.totals
        ? formatCell(reportQuery.data.totals[key])
        : undefined,
  }));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Analytics & Exports"
        title="Reports Hub"
        description="Dataset totals reconcile with Dashboard KPIs. CSV exports enforce formula-injection protection."
        actions={
          <PermissionGate permission="export.run">
            <Button variant="secondary" onClick={() => void handleExportCsv()}>
              <Download className="h-4 w-4" strokeWidth={1.5} />
              Export CSV
            </Button>
          </PermissionGate>
        }
      />

      <Card>
        <CardContent className="grid grid-cols-1 gap-3.5 pt-4 sm:grid-cols-2 sm:pt-5 lg:grid-cols-5">
          <Select
            label="Report"
            value={reportKey}
            onChange={(e) => setReportKey(e.target.value)}
            options={REPORT_OPTIONS}
          />
          <DatePicker label="From (IST)" value={dateFrom} onChange={setDateFrom} />
          <DatePicker label="To (IST)" value={dateTo} onChange={setDateTo} />
          <Select
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="All categories"
            options={[
              { value: 'monthly', label: 'Monthly Salary' },
              { value: 'daily', label: 'Daily Wage' },
            ]}
          />
          <Input
            label="Search"
            placeholder="Name or code…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </CardContent>
      </Card>

      {/* Saved Presets (E-24) */}
      <Card className="p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          {(presetsQuery.data ?? []).length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-[0.04em] uppercase text-text-muted">
                Presets:
              </span>
              {(presetsQuery.data ?? []).map((p) => (
                <Button
                  key={p.id}
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setDateFrom(p.filters.date_from ?? dateFrom);
                    setDateTo(p.filters.date_to ?? dateTo);
                    setCategory(p.filters.category ?? '');
                    setQ(p.filters.q ?? '');
                  }}
                >
                  {p.name}
                </Button>
              ))}
            </div>
          ) : (
            <span className="text-[12px] text-text-muted">
              Save your current filter combination as a reusable preset.
            </span>
          )}
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-end">
            <div className="w-full sm:w-56">
              <Input
                aria-label="Preset name"
                placeholder="Save current filters as…"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
              />
            </div>
            <Button
              variant="secondary"
              size="md"
              disabled={!presetName.trim()}
              onClick={() => savePresetMutation.mutate()}
              className="w-full sm:w-auto"
            >
              Save Preset
            </Button>
          </div>
        </div>
      </Card>

      <DataTable
        columns={columns}
        rows={rows}
        getRowKey={(r) => JSON.stringify(r)}
        isLoading={reportQuery.isLoading}
        showTotalsRow={Boolean(reportQuery.data?.totals)}
        emptyMessage="No records match the selected filters."
      />
    </div>
  );
}
