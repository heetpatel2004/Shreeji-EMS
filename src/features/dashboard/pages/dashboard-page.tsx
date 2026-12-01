import { ArrowRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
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
import { callApiRpc } from '@/lib/api-rpc';
import { formatDate, formatINR } from '@/lib/format';

interface DashboardSummaryResponse {
  as_of_ist: string;
  period_start: string;
  period_end: string;
  is_estimate: boolean;
  active_employees: { monthly: number; daily: number; total: number };
  today_attendance: {
    present: number;
    half_day: number;
    absent: number;
    unmarked: number;
    completion_pct: number;
  };
  estimated_payroll: string | null;
  outstanding_advances: string | null;
  unpaid_finalized_payroll: string | null;
  upcoming_holidays: Array<{ holiday_date: string; name: string; kind: string }>;
  action_inbox: Array<{ priority: number; type: string; title: string; link: string }>;
}

export function DashboardPage() {
  const { hasPerm } = useAuth();
  const canSalary = hasPerm('salary.view');
  const [category, setCategory] = useState('');

  const dashQuery = useQuery({
    queryKey: ['dashboard-summary', category],
    queryFn: () =>
      callApiRpc<DashboardSummaryResponse>('dashboard_summary', {
        p_category: category || null,
      }),
  });

  const d = dashQuery.data;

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
            isLoading={dashQuery.isFetching}
            onClick={() => void dashQuery.refetch()}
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
