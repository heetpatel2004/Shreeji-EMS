import { ArrowRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  KPI,
  PermissionGate,
  Select,
  Skeleton,
} from '@/components/ui';
import { useAuth } from '@/features/auth';
import {
  AttendanceBreakdownCard,
  AttendanceTrendChart,
} from '@/features/dashboard/components/attendance-charts';
import { TopPerformersCard } from '@/features/dashboard/components/top-performers-card';
import type {
  AnalyticsRangePreset,
  DashboardAttendanceAnalyticsResponse,
  DashboardSummaryResponse,
} from '@/features/dashboard/types';
import { callApiRpc } from '@/lib/api-rpc';
import { monthStartInBusinessTZ, shiftBusinessDate, todayInBusinessTZ } from '@/lib/dates';
import { formatDate, formatINR } from '@/lib/format';

const RANGE_OPTIONS: ReadonlyArray<{ key: AnalyticsRangePreset; label: string }> = [
  { key: '7d', label: '7D' },
  { key: '14d', label: '14D' },
  { key: 'mtd', label: 'This Month' },
  { key: '30d', label: '30D' },
];

function computeAnalyticsWindow(
  preset: AnalyticsRangePreset,
  today: string,
): { start: string; end: string } {
  if (preset === '7d') return { start: shiftBusinessDate(today, -6), end: today };
  if (preset === '14d') return { start: shiftBusinessDate(today, -13), end: today };
  if (preset === '30d') return { start: shiftBusinessDate(today, -29), end: today };
  return { start: monthStartInBusinessTZ(today), end: today };
}

export function DashboardPage() {
  const { hasPerm } = useAuth();
  const canSalary = hasPerm('salary.view');
  const canAttendance = hasPerm('attendance.read');
  const [category, setCategory] = useState('');
  const [rangePreset, setRangePreset] = useState<AnalyticsRangePreset>('mtd');
  const today = todayInBusinessTZ();

  const analyticsWindow = useMemo(
    () => computeAnalyticsWindow(rangePreset, today),
    [rangePreset, today],
  );

  const dashQuery = useQuery({
    queryKey: ['dashboard-summary', category],
    queryFn: () =>
      callApiRpc<DashboardSummaryResponse>('dashboard_summary', {
        p_category: category || null,
      }),
  });

  const analyticsQuery = useQuery({
    queryKey: [
      'dashboard-attendance-analytics',
      analyticsWindow.start,
      analyticsWindow.end,
      category,
    ],
    enabled: canAttendance,
    queryFn: () =>
      callApiRpc<DashboardAttendanceAnalyticsResponse>('dashboard_attendance_analytics', {
        p_start: analyticsWindow.start,
        p_end: analyticsWindow.end,
        p_category: category || null,
      }),
  });

  const d = dashQuery.data;
  const analytics = analyticsQuery.data;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-text">Dashboard</h1>
          <p className="text-[13px] text-text-muted">
            {d ? `Last refreshed ${d.as_of_ist} IST` : 'Loading overview…'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <Select
              aria-label="Filter category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="All categories"
              options={[
                { value: 'monthly', label: 'Monthly Salary' },
                { value: 'daily', label: 'Daily Wage' },
              ]}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            isLoading={dashQuery.isFetching || analyticsQuery.isFetching}
            onClick={() => {
              void dashQuery.refetch();
              if (canAttendance) {
                void analyticsQuery.refetch();
              }
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {dashQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : d ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KPI
              label="Active Employees"
              value={String(d.active_employees.total)}
              helper={`${d.active_employees.monthly} Monthly · ${d.active_employees.daily} Daily`}
            />
            <KPI
              label="Attendance Today"
              value={`${d.today_attendance.completion_pct}%`}
              helper={`P:${d.today_attendance.present} · H:${d.today_attendance.half_day} · A:${d.today_attendance.absent} · U:${d.today_attendance.unmarked}`}
            />
            {canSalary ? (
              <KPI
                label="Estimated Payroll"
                value={formatINR(d.estimated_payroll ?? '0')}
                badge="estimate"
                helper={
                  <span className="inline-flex items-center gap-1 text-success">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Reconciled with payroll engine
                  </span>
                }
              />
            ) : null}
            {canSalary ? (
              <KPI
                label="Outstanding Advances"
                value={formatINR(d.outstanding_advances ?? '0')}
                helper={`Unpaid finalized: ${formatINR(d.unpaid_finalized_payroll ?? '0')}`}
              />
            ) : null}
          </div>

          <PermissionGate permission="attendance.read">
            <section aria-label="Attendance analytics" className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-semibold text-text">
                    Attendance Graphs &amp; Top Performers
                  </h2>
                  <p className="text-[12px] text-text-muted">
                    Interactive trend, completion mix, and employee attendance ranking
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Analytics timeframe"
                  className="inline-flex rounded-[var(--radius-input)] border border-border bg-surface p-0.5"
                >
                  {RANGE_OPTIONS.map((opt) => (
                    <Button
                      key={opt.key}
                      type="button"
                      size="sm"
                      variant={rangePreset === opt.key ? 'primary' : 'ghost'}
                      aria-pressed={rangePreset === opt.key}
                      onClick={() => setRangePreset(opt.key)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              </div>

              {analyticsQuery.isLoading ? (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                  <Skeleton className="h-72 lg:col-span-2" />
                  <Skeleton className="h-72" />
                </div>
              ) : analytics && analytics.summary ? (
                <>
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                    <AttendanceTrendChart
                      days={analytics.daily_trend ?? []}
                      start={analytics.start}
                      end={analytics.end}
                    />
                    <AttendanceBreakdownCard summary={analytics.summary} />
                  </div>

                  <TopPerformersCard
                    topEmployees={analytics.top_employees ?? []}
                    needsAttention={analytics.needs_attention ?? []}
                    totalRanked={analytics.total_employees_ranked ?? 0}
                  />
                </>
              ) : null}
            </section>
          </PermissionGate>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Action Inbox (E-10) */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Action Inbox (E-10)</CardTitle>
                <CardDescription>Prioritized tasks requiring attention today.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {d.action_inbox.length === 0 ? (
                  <p className="text-[13px] text-success">
                    All caught up — no pending attendance, advances, or payroll actions.
                  </p>
                ) : (
                  d.action_inbox.map((item, idx) => (
                    <Link
                      key={`${item.type}-${idx}`}
                      to={item.link}
                      className="flex items-center justify-between gap-3 rounded-[var(--radius-badge)] border border-border px-3.5 py-2.5 text-[13px] transition-colors hover:bg-surface-subtle"
                    >
                      <span className="font-medium text-text">{item.title}</span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-accent" />
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Upcoming Holidays */}
            <Card>
              <CardHeader>
                <CardTitle>Upcoming Holidays</CardTitle>
                <CardDescription>Next 30 days (IST)</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {d.upcoming_holidays.length === 0 ? (
                  <p className="text-[13px] text-text-muted">No holidays in the next 30 days.</p>
                ) : (
                  d.upcoming_holidays.map((h) => (
                    <div
                      key={h.holiday_date}
                      className="flex items-center justify-between rounded-[var(--radius-badge)] border border-border px-3 py-2 text-[13px]"
                    >
                      <div>
                        <div className="font-medium">{h.name}</div>
                        <div className="font-mono text-[12px] text-text-muted">
                          {formatDate(h.holiday_date)}
                        </div>
                      </div>
                      <Badge tone="neutral">{h.kind}</Badge>
                    </div>
                  ))
                )}
                <PermissionGate permission="payroll.read">
                  <Link
                    to="/reports"
                    className="mt-2 text-[12px] font-medium text-accent hover:underline"
                  >
                    Open Reports Hub →
                  </Link>
                </PermissionGate>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
