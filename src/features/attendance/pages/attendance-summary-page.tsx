import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DatePicker,
  PageHeader,
  Select,
  Tabs,
  TabsList,
  TabsTrigger,
  type DataTableColumn,
} from '@/components/ui';
import type {
  AttendanceSummaryEmployeeRow,
  AttendanceSummaryResponse,
} from '@/features/attendance/types';
import { callApiRpc } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';

function monthStart(dateStr: string): string {
  return `${dateStr.slice(0, 7)}-01`;
}

function weekStart(dateStr: string): string {
  const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = utc.getUTCDay(); // 0=Sun, 1=Mon
  const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  utc.setUTCDate(utc.getUTCDate() - diffToMon);
  return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
}

function quarterStart(dateStr: string): string {
  const year = dateStr.slice(0, 4);
  const month = Number(dateStr.slice(5, 7));
  const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
  return `${year}-${String(qStartMonth).padStart(2, '0')}-01`;
}

export function AttendanceSummaryPage() {
  const today = todayInBusinessTZ();
  const [preset, setPreset] = useState<'day' | 'week' | 'month' | 'quarter' | 'year' | 'custom'>(
    'month',
  );
  const [startDate, setStartDate] = useState(() => monthStart(today));
  const [endDate, setEndDate] = useState(today);
  const [category, setCategory] = useState('');

  const handlePresetChange = (next: typeof preset) => {
    setPreset(next);
    if (next === 'day') {
      setStartDate(today);
      setEndDate(today);
    } else if (next === 'week') {
      setStartDate(weekStart(today));
      setEndDate(today);
    } else if (next === 'month') {
      setStartDate(monthStart(today));
      setEndDate(today);
    } else if (next === 'quarter') {
      setStartDate(quarterStart(today));
      setEndDate(today);
    } else if (next === 'year') {
      setStartDate(`${today.slice(0, 4)}-01-01`);
      setEndDate(today);
    }
  };

  const summaryQuery = useQuery({
    queryKey: ['attendance-summary', startDate, endDate, category],
    queryFn: () =>
      callApiRpc<AttendanceSummaryResponse>('attendance_summary', {
        p_start: startDate,
        p_end: endDate,
        p_group_by: 'employee',
        p_category: category || null,
      }),
  });

  const totals = summaryQuery.data?.totals;

  const columns: readonly DataTableColumn<AttendanceSummaryEmployeeRow>[] = [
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
        <Link
          to={`/employees/${r.employee_id}`}
          className="font-medium text-accent hover:underline"
        >
          {r.full_name}
        </Link>
      ),
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      cell: (r) => r.present_count,
      totalsCell: totals?.present_count ?? 0,
    },
    {
      key: 'half',
      header: 'Half-day',
      align: 'right',
      cell: (r) => r.half_day_count,
      totalsCell: totals?.half_day_count ?? 0,
    },
    {
      key: 'absent',
      header: 'Absent',
      align: 'right',
      cell: (r) => r.absent_count,
      totalsCell: totals?.absent_count ?? 0,
    },
    {
      key: 'missing',
      header: 'Missing',
      align: 'right',
      cell: (r) =>
        r.missing_count > 0 ? (
          <Link to={`/attendance/daily?date=${startDate}`}>
            <Badge tone="warning">{r.missing_count}</Badge>
          </Link>
        ) : (
          0
        ),
      totalsCell: totals?.missing_count ?? 0,
    },
    {
      key: 'payable',
      header: 'Payable Days',
      align: 'right',
      cell: (r) => <span className="font-semibold">{r.payable_days}</span>,
      totalsCell: totals?.payable_days ?? '0.00',
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Attendance Analytics"
        title="Attendance Summary"
        description={
          <>
            Scheduled days in range:{' '}
            <span className="num font-semibold text-text">
              {summaryQuery.data?.scheduled_days ?? '—'}
            </span>
          </>
        }
        actions={
          <Link to="/attendance/daily" className="w-full sm:w-auto">
            <Button variant="primary" className="w-full sm:w-auto">
              Daily Grid
            </Button>
          </Link>
        }
      />

      <Tabs value={preset} onValueChange={(v) => handlePresetChange(v as typeof preset)}>
        <TabsList>
          <TabsTrigger value="day">Day</TabsTrigger>
          <TabsTrigger value="week">Week</TabsTrigger>
          <TabsTrigger value="month">Month</TabsTrigger>
          <TabsTrigger value="quarter">Quarter</TabsTrigger>
          <TabsTrigger value="year">Year</TabsTrigger>
          <TabsTrigger value="custom">Custom</TabsTrigger>
        </TabsList>
      </Tabs>

      <Card className="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <DatePicker label="From (IST)" value={startDate} onChange={setStartDate} />
          <DatePicker label="To (IST)" value={endDate} onChange={setEndDate} />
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
        </div>
      </Card>

      <DataTable
        columns={columns}
        rows={summaryQuery.data?.rows ?? []}
        getRowKey={(r) => r.employee_id}
        isLoading={summaryQuery.isLoading}
        showTotalsRow
        emptyMessage="No attendance records in this range."
        renderMobileCard={(r) => (
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <Link
                  to={`/employees/${r.employee_id}`}
                  className="truncate text-[14px] font-semibold text-accent hover:underline"
                >
                  {r.full_name}
                </Link>
                <div className="font-mono text-[12px] text-text-muted">{r.employee_code}</div>
              </div>
              <div className="text-right">
                <div className="text-[11px] font-medium uppercase text-text-muted">Payable</div>
                <div className="num text-[15px] font-bold text-text">{r.payable_days} d</div>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5 rounded-[var(--radius-input)] bg-surface-subtle/70 p-2 text-center text-[11px]">
              <div>
                <div className="text-text-muted">Present</div>
                <div className="num font-semibold text-success">{r.present_count}</div>
              </div>
              <div>
                <div className="text-text-muted">Half</div>
                <div className="num font-semibold text-warning">{r.half_day_count}</div>
              </div>
              <div>
                <div className="text-text-muted">Absent</div>
                <div className="num font-semibold text-danger">{r.absent_count}</div>
              </div>
              <div>
                <div className="text-text-muted">Missing</div>
                <div className="num font-semibold text-text">{r.missing_count}</div>
              </div>
            </div>
          </div>
        )}
      />
    </div>
  );
}
