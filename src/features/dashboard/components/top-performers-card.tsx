import { AlertTriangle, ArrowRight, Flame, Sparkles, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui';
import type { EmployeeAttendanceRank } from '@/features/dashboard/types';

type LeaderboardView = 'top' | 'attention';

function getProgressColorClass(pct: number): string {
  if (pct >= 90) return 'bg-success';
  if (pct >= 75) return 'bg-warning';
  return 'bg-danger';
}

function getScoreBadgeTone(pct: number): 'success' | 'warning' | 'danger' {
  if (pct >= 90) return 'success';
  if (pct >= 75) return 'warning';
  return 'danger';
}

export function TopPerformersCard({
  topEmployees,
  needsAttention,
  totalRanked,
}: {
  topEmployees: EmployeeAttendanceRank[];
  needsAttention: EmployeeAttendanceRank[];
  totalRanked: number;
}) {
  const [view, setView] = useState<LeaderboardView>('top');

  const rows = view === 'top' ? topEmployees : needsAttention;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-badge)] border border-accent/20 bg-accent-soft text-accent">
              <Trophy className="h-3.5 w-3.5" strokeWidth={1.75} />
            </span>
            <CardTitle>Employee Attendance Performance</CardTitle>
          </div>
          <CardDescription className="mt-1">
            Ranked by attendance completion, payable days, and active streak ({totalRanked}{' '}
            employees evaluated)
          </CardDescription>
        </div>

        <div className="grid w-full grid-cols-2 gap-1 rounded-[var(--radius-input)] border border-border bg-surface-subtle p-1 shadow-[var(--shadow-control)] sm:inline-flex sm:w-auto">
          <Button
            type="button"
            size="sm"
            variant={view === 'top' ? 'primary' : 'ghost'}
            aria-pressed={view === 'top'}
            onClick={() => setView('top')}
            className="w-full sm:w-auto"
          >
            <Trophy className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
            <span className="truncate">Top Performers ({topEmployees.length})</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={view === 'attention' ? 'primary' : 'ghost'}
            aria-pressed={view === 'attention'}
            onClick={() => setView('attention')}
            className="w-full sm:w-auto"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
            <span className="truncate">Needs Attention ({needsAttention.length})</span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {rows.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-text-muted">
            {view === 'top'
              ? 'No employee attendance records found in this timeframe.'
              : 'All tracked employees achieved 100% attendance in this timeframe.'}
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-border rounded-[var(--radius-input)] border border-border">
            {rows.map((emp, idx) => (
              <Link
                key={emp.employee_id}
                to={`/employees/${emp.employee_id}`}
                className="flex flex-col gap-2 px-3.5 py-3 transition-colors hover:bg-surface-subtle sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-badge)] font-mono text-[12px] font-semibold ${
                      view === 'top' && idx === 0
                        ? 'bg-accent-soft text-accent'
                        : 'bg-surface-subtle text-text-muted'
                    }`}
                  >
                    #{idx + 1}
                  </span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[14px] font-medium text-text">
                        {emp.full_name}
                      </span>
                      <span className="font-mono text-[12px] text-text-muted">
                        {emp.employee_code}
                      </span>
                      <Badge tone="neutral">{emp.category}</Badge>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-text-muted tabular-nums">
                      <span>Present: {emp.present_count}</span>
                      {emp.half_day_count > 0 ? <span>Half: {emp.half_day_count}</span> : null}
                      {emp.absent_count > 0 ? (
                        <span className="text-danger">Absent: {emp.absent_count}</span>
                      ) : null}
                      {emp.unmarked_count > 0 ? (
                        <span className="text-warning">Unmarked: {emp.unmarked_count}</span>
                      ) : null}
                      {emp.streak_days >= 2 ? (
                        <span className="inline-flex items-center gap-1 font-medium text-success">
                          <Flame className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {emp.streak_days}d streak
                        </span>
                      ) : null}
                      {emp.holiday_override_count > 0 ? (
                        <span className="inline-flex items-center gap-1 font-medium text-accent">
                          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />+
                          {emp.holiday_override_count} off-day
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3 sm:w-64 sm:justify-end">
                  <div className="flex flex-1 flex-col gap-1 sm:max-w-[140px]">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        role="progressbar"
                        aria-valuenow={emp.attendance_pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${emp.full_name} attendance rate`}
                        className={`h-full rounded-full ${getProgressColorClass(emp.attendance_pct)}`}
                        style={{ width: `${Math.min(100, Math.max(0, emp.attendance_pct))}%` }}
                      />
                    </div>
                    <span className="text-right font-mono text-[11px] tabular-nums text-text-muted">
                      {emp.payable_days} / {emp.scheduled_days} d
                    </span>
                  </div>

                  <Badge tone={getScoreBadgeTone(emp.attendance_pct)}>{emp.attendance_pct}%</Badge>
                </div>
              </Link>
            ))}
          </div>
        )}

        <div className="flex justify-end">
          <Link
            to="/attendance/summary"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline"
          >
            View Full Attendance Summary
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
