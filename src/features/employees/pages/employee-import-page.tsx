import { ArrowLeft, Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  Input,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { callApiRpc } from '@/lib/api-rpc';
import { parseEmployeeCsv, type EmployeeCsvRow } from '@/lib/csv';

interface DryRunRowResult {
  row_number: number;
  full_name: string;
  valid: boolean;
  error: string | null;
  warning: string | null;
}

interface DryRunResponse {
  total: number;
  rows: DryRunRowResult[];
}

export function EmployeeImportPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [step, setStep] = useState<'upload' | 'validate' | 'done'>('upload');
  const [parsedRows, setParsedRows] = useState<EmployeeCsvRow[]>([]);
  const [dryRun, setDryRun] = useState<DryRunResponse | null>(null);
  const [reason, setReason] = useState('Initial CSV onboarding import');
  const [parseError, setParseError] = useState<string | null>(null);

  const dryRunMutation = useMutation({
    mutationFn: (rows: EmployeeCsvRow[]) =>
      callApiRpc<DryRunResponse>('import_employees_dry_run', { p_rows: rows }),
    onSuccess: (res) => {
      setDryRun(res);
      setStep('validate');
    },
    onError: (err) => {
      notify({
        title: 'Dry-run validation failed',
        description: err instanceof Error ? err.message : 'Unable to validate CSV.',
        tone: 'danger',
      });
    },
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      callApiRpc<{ inserted: number }>('import_employees_commit', {
        p_rows: parsedRows,
        p_reason: reason.trim(),
      }),
    onSuccess: (res) => {
      notify({
        title: `Imported ${res.inserted} employees`,
        tone: 'success',
      });
      setStep('done');
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
      void navigate('/employees');
    },
    onError: (err) => {
      notify({
        title: 'Import failed',
        description: err instanceof Error ? err.message : 'All rows rolled back.',
        tone: 'danger',
      });
    },
  });

  const handleDownloadTemplate = () => {
    const template =
      'full_name,phone,email,village,joining_date,category,rate,status\nAarav Patel,9876543210,aarav@example.com,Anand,2026-11-01,monthly,26000,active\n';
    const blob = new Blob([template], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'employees_import_template.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (file: File | undefined) => {
    setParseError(null);
    if (!file) return;
    try {
      const text = await file.text();
      const rows = parseEmployeeCsv(text);
      if (rows.length === 0) {
        setParseError('CSV file has no data rows.');
        return;
      }
      setParsedRows(rows);
      dryRunMutation.mutate(rows);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Invalid CSV file.');
    }
  };

  const invalidCount = (dryRun?.rows ?? []).filter((r) => !r.valid).length;

  const columns: readonly DataTableColumn<DryRunRowResult>[] = [
    {
      key: 'row',
      header: 'Row',
      cell: (r) => <span className="num font-mono text-[12px]">{r.row_number}</span>,
    },
    {
      key: 'name',
      header: 'Employee Name',
      cell: (r) => <span className="font-medium">{r.full_name || '—'}</span>,
    },
    {
      key: 'valid',
      header: 'Status',
      cell: (r) => (
        <Badge tone={r.valid ? (r.warning ? 'warning' : 'success') : 'danger'}>
          {r.valid ? (r.warning ? 'Warning' : 'Valid') : 'Error'}
        </Badge>
      ),
    },
    {
      key: 'details',
      header: 'Validation Message',
      cell: (r) => (
        <span className={r.error ? 'text-danger' : 'text-text-muted'}>
          {r.error ?? r.warning ?? 'Ready to import'}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link to="/employees" className="inline-flex items-center gap-1.5 text-[13px] text-accent">
          <ArrowLeft className="h-4 w-4" /> Back to Employees
        </Link>
        <h1 className="mt-1 text-[24px] font-semibold tracking-tight text-text">
          CSV Employee Import Wizard
        </h1>
        <p className="text-[13px] text-text-muted">
          Upload up to 2,000 rows, verify dry-run results, and commit atomically (E-04).
        </p>
      </div>

      {step === 'upload' ? (
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle>Step 1: Upload CSV</CardTitle>
            <CardDescription>
              Download the template, fill employee rows, and upload for server dry-run validation.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div>
              <Button variant="secondary" onClick={handleDownloadTemplate}>
                <Download className="h-4 w-4" strokeWidth={1.5} />
                Download CSV Template
              </Button>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="csv-upload" className="text-[13px] font-medium text-text">
                Select CSV file
              </label>
              <input
                id="csv-upload"
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
                className="text-[13px] text-text-muted"
              />
              {parseError ? (
                <p className="text-[12px] text-danger" role="alert">
                  {parseError}
                </p>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {step === 'validate' && dryRun ? (
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Step 2: Dry-Run Validation Report</CardTitle>
              <CardDescription>
                {dryRun.total} rows checked · {invalidCount} errors
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end justify-between gap-4">
              <div className="w-full max-w-md">
                <Input
                  label="Audit reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setStep('upload');
                    setDryRun(null);
                  }}
                >
                  Upload Different File
                </Button>
                <Button
                  variant="primary"
                  disabled={invalidCount > 0 || !reason.trim()}
                  isLoading={commitMutation.isPending}
                  onClick={() => commitMutation.mutate()}
                >
                  <Upload className="h-4 w-4" strokeWidth={1.5} />
                  Commit {dryRun.total} Employees
                </Button>
              </div>
            </CardContent>
          </Card>

          <DataTable columns={columns} rows={dryRun.rows} getRowKey={(r) => String(r.row_number)} />
        </div>
      ) : null}
    </div>
  );
}
