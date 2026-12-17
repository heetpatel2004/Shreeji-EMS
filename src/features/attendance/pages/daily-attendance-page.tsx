import { AlertTriangle, CheckCheck, Copy, RotateCcw, Save } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  useToast,
} from '@/components/ui';
import type { AttendanceGridResponse, AttendanceMarkStatus } from '@/features/attendance/types';
import { useAuth } from '@/features/auth';
import { callApiRpc } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';
import { cn } from '@/lib/utils';

type DraftMap = Record<string, AttendanceMarkStatus | null>;

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function DailyAttendancePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { hasPerm } = useAuth();
  const canWrite = hasPerm('attendance.write');

  const initialDate = searchParams.get('date') ?? todayInBusinessTZ();
  const [workDate, setWorkDate] = useState(initialDate);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<DraftMap>({});
  const [focusedIndex, setFocusedIndex] = useState(0);

  const paramDate = searchParams.get('date');
  useEffect(() => {
    if (paramDate && /^\d{4}-\d{2}-\d{2}$/.test(paramDate) && paramDate !== workDate) {
      const t = window.setTimeout(() => {
        setWorkDate(paramDate);
        setDrafts({});
      }, 0);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [paramDate, workDate]);

  const [holidayConfirmOpen, setHolidayConfirmOpen] = useState(false);
  const [holidayReason, setHolidayReason] = useState('');
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const gridQuery = useQuery({
    queryKey: ['attendance-grid', workDate, category, search],
    queryFn: () =>
      callApiRpc<AttendanceGridResponse>('attendance_grid', {
        p_work_date: workDate,
        p_filters: { category, q: search },
      }),
  });

  const rows = useMemo(() => gridQuery.data?.rows ?? [], [gridQuery.data?.rows]);

  const effectiveStatus = useCallback(
    (empId: string, serverStatus: AttendanceMarkStatus | 'unmarked' | null) => {
      if (Object.prototype.hasOwnProperty.call(drafts, empId)) {
        return drafts[empId] ?? null;
      }
      return serverStatus === 'unmarked' ? null : serverStatus;
    },
    [drafts],
  );

  const dirtyCount = Object.keys(drafts).length;

  const counts = useMemo(() => {
    let present = 0;
    let halfDay = 0;
    let absent = 0;
    let unmarked = 0;
    for (const r of rows) {
      const s = effectiveStatus(r.employee_id, r.status);
      if (s === 'present') present++;
      else if (s === 'half_day') halfDay++;
      else if (s === 'absent') absent++;
      else unmarked++;
    }
    return {
      present,
      halfDay,
      absent,
      unmarked,
      marked: rows.length - unmarked,
      total: rows.length,
    };
  }, [effectiveStatus, rows]);

  const setRowStatus = useCallback((empId: string, status: AttendanceMarkStatus | null) => {
    setDrafts((prev) => ({ ...prev, [empId]: status }));
  }, []);

  const saveMutation = useMutation({
    mutationFn: async (opts: { confirmHoliday: boolean; holidayReason?: string }) => {
      const payloadRows = rows
        .map((r) => {
          const next = effectiveStatus(r.employee_id, r.status);
          if (!next) return null;
          return {
            employee_id: r.employee_id,
            status: next,
            expected_version: r.row_version,
          };
        })
        .filter(
          (
            x,
          ): x is { employee_id: string; status: AttendanceMarkStatus; expected_version: number } =>
            x !== null,
        );

      return callApiRpc<{ saved_count: number }>('save_attendance', {
        p_work_date: workDate,
        p_rows: payloadRows,
        p_confirm_holiday: opts.confirmHoliday,
        p_holiday_reason: opts.holidayReason ?? null,
      });
    },
    onSuccess: (res) => {
      setConflictMessage(null);
      setHolidayConfirmOpen(false);
      setHolidayReason('');
      setDrafts({});
      notify({
        title: `Saved attendance for ${res.saved_count} employees`,
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['attendance-grid', workDate] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-preflight'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-register'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-periods'] });
      void queryClient.invalidateQueries({ queryKey: ['report-run'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-payroll'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-timeline'] });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Unable to save attendance.';
      if (msg.includes('HOLIDAY_CONFIRM_REQUIRED')) {
        setHolidayConfirmOpen(true);
        return;
      }
      if (msg.includes('CONFLICT')) {
        setConflictMessage(msg);
        return;
      }
      notify({ title: 'Save failed', description: msg, tone: 'danger' });
    },
  });

  const handleCopyPreviousDay = async () => {
    const prevDate = shiftIsoDate(workDate, -1);
    try {
      const prevGrid = await callApiRpc<AttendanceGridResponse>('attendance_grid', {
        p_work_date: prevDate,
        p_filters: {},
      });
      const nextDrafts: DraftMap = {};
      for (const prevRow of prevGrid.rows) {
        if (
          prevRow.status === 'present' ||
          prevRow.status === 'half_day' ||
          prevRow.status === 'absent'
        ) {
          nextDrafts[prevRow.employee_id] = prevRow.status;
        }
      }
      setDrafts(nextDrafts);
      notify({ title: `Copied statuses from ${prevDate}`, tone: 'info' });
    } catch (err) {
      notify({
        title: 'Copy failed',
        description: err instanceof Error ? err.message : 'Unable to fetch previous day.',
        tone: 'danger',
      });
    }
  };

  // Keyboard-first navigation (E-14)
  useEffect(() => {
    if (!canWrite) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          saveMutation.mutate({ confirmHoliday: false });
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveMutation.mutate({ confirmHoliday: false });
        return;
      }

      const activeRow = rows[focusedIndex];
      if (!activeRow) return;

      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.min(rows.length - 1, prev + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key.toLowerCase() === 'p') {
        setRowStatus(activeRow.employee_id, 'present');
      } else if (e.key.toLowerCase() === 'a') {
        setRowStatus(activeRow.employee_id, 'absent');
      } else if (e.key.toLowerCase() === 'h') {
        setRowStatus(activeRow.employee_id, 'half_day');
      } else if (e.key.toLowerCase() === 'u') {
        setRowStatus(activeRow.employee_id, null);
      } else if (e.key === ' ') {
        e.preventDefault();
        const cur = effectiveStatus(activeRow.employee_id, activeRow.status);
        const order: Array<AttendanceMarkStatus | null> = ['present', 'half_day', 'absent', null];
        const next = order[(order.indexOf(cur) + 1) % order.length] ?? null;
        setRowStatus(activeRow.employee_id, next);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canWrite, effectiveStatus, focusedIndex, rows, saveMutation, setRowStatus]);

  const affectedWorkingCount = rows.filter((r) => {
    const s = effectiveStatus(r.employee_id, r.status);
    return s === 'present' || s === 'half_day';
  }).length;

  return (
    <div className="flex flex-col gap-5 pb-20 md:pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.06em] uppercase text-accent">
            Daily Operations
          </div>
          <h1 className="text-[22px] font-bold tracking-[-0.025em] text-text sm:text-[26px]">
            Daily Attendance
          </h1>
          <p className="hidden text-[13px] text-text-muted sm:block">
            Keyboard: ↑↓ move · P/A/H/U mark · Space toggle · Ctrl+S save.
          </p>
          <p className="text-[12px] text-text-muted sm:hidden">
            Tap P / H / A per worker, then save your changes.
          </p>
        </div>
        <Link to="/attendance/summary">
          <Button variant="secondary" className="w-full sm:w-auto">
            Period Summary
          </Button>
        </Link>
      </div>

      {/* Filters */}
      <Card className="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <DatePicker
            label="Work date (IST)"
            value={workDate}
            max={todayInBusinessTZ()}
            onChange={(d) => {
              setWorkDate(d);
              setDrafts({});
              setSearchParams({ date: d });
            }}
          />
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
            label="Search employee"
            placeholder="Name or EMP code…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </Card>

      {/* Holiday Banner */}
      {gridQuery.data && !gridQuery.data.is_scheduled ? (
        <div
          role="note"
          className="flex items-center gap-2.5 rounded-[var(--radius-card)] border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>{gridQuery.data.holiday_name ?? 'Non-working day'}:</strong> Marking employees
            Present or Half-day will prompt for confirmation and reason.
          </span>
        </div>
      ) : null}

      {/* Conflict Banner */}
      {conflictMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger"
        >
          <span>{conflictMessage}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setConflictMessage(null);
              setDrafts({});
              void queryClient.invalidateQueries({ queryKey: ['attendance-grid', workDate] });
            }}
          >
            Reload Server Data
          </Button>
        </div>
      ) : null}

      {/* Sticky Progress Bar */}
      <div className="sticky top-14 z-10 flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface/95 p-3.5 shadow-[var(--shadow-card)] backdrop-blur-md sm:top-15 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="num font-semibold text-text">
            {counts.marked} of {counts.total} marked
          </span>
          <StatusBadge status="present" labelOverride={`P: ${counts.present}`} />
          <StatusBadge status="half-day" labelOverride={`H: ${counts.halfDay}`} />
          <StatusBadge status="absent" labelOverride={`A: ${counts.absent}`} />
          <StatusBadge status="unmarked" labelOverride={`U: ${counts.unmarked}`} />
        </div>

        {canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const all: DraftMap = {};
                for (const r of rows) all[r.employee_id] = 'present';
                setDrafts(all);
              }}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all Present
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void handleCopyPreviousDay()}>
              <Copy className="h-3.5 w-3.5" />
              Copy previous day
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={dirtyCount === 0}
              onClick={() => setDrafts({})}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={saveMutation.isPending}
              onClick={() => saveMutation.mutate({ confirmHoliday: false })}
            >
              <Save className="h-3.5 w-3.5" />
              Save ({counts.marked})
            </Button>
          </div>
        ) : null}
      </div>

      {/* Attendance Grid */}
      {gridQuery.isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((row, idx) => {
            const current = effectiveStatus(row.employee_id, row.status);
            const isFocused = idx === focusedIndex;
            return (
              <Card
                key={row.employee_id}
                onClick={() => setFocusedIndex(idx)}
                className={cn(
                  'flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between',
                  isFocused ? 'border-accent ring-1 ring-accent-soft' : '',
                )}
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[12px] text-text-muted">{row.employee_code}</span>
                  <div>
                    <div className="font-medium text-text">{row.full_name}</div>
                    <div className="flex items-center gap-2 text-[12px] text-text-muted">
                      <span>{row.category ?? '—'}</span>
                      {row.missing && !current ? <Badge tone="neutral">Missing</Badge> : null}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 sm:flex sm:items-center sm:gap-1.5">
                  {(
                    [
                      { key: 'present', label: 'P', full: 'Present' },
                      { key: 'half_day', label: 'H', full: 'Half-day' },
                      { key: 'absent', label: 'A', full: 'Absent' },
                    ] as const
                  ).map((opt) => {
                    const active = current === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={!canWrite}
                        aria-label={`${row.full_name} ${opt.full}`}
                        aria-pressed={active}
                        onClick={() => setRowStatus(row.employee_id, opt.key)}
                        className={cn(
                          'h-12 min-w-[48px] cursor-pointer rounded-[var(--radius-input)] border px-3 text-[13px] font-semibold shadow-[var(--shadow-control)] transition-all duration-[var(--duration-fast)] active:translate-y-px sm:h-9 sm:min-w-[44px]',
                          active
                            ? opt.key === 'present'
                              ? 'border-success bg-success-soft text-success'
                              : opt.key === 'half_day'
                                ? 'border-warning bg-warning-soft text-warning'
                                : 'border-danger bg-danger-soft text-danger'
                            : 'border-border bg-surface text-text-muted hover:border-[var(--border-strong)] hover:bg-surface-subtle',
                          !canWrite ? 'cursor-not-allowed opacity-60' : '',
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={!canWrite}
                    aria-label={`${row.full_name} Clear`}
                    onClick={() => setRowStatus(row.employee_id, null)}
                    className="h-12 cursor-pointer rounded-[var(--radius-input)] border border-border bg-surface px-2.5 text-[12px] font-medium text-text-muted shadow-[var(--shadow-control)] transition-colors hover:border-[var(--border-strong)] hover:bg-surface-subtle hover:text-text active:translate-y-px sm:h-9"
                  >
                    Clear
                  </button>
                </div>
              </Card>
            );
          })}
          {rows.length === 0 ? (
            <Card className="p-8 text-center text-[13px] text-text-muted">
              No eligible employees for {workDate}.
            </Card>
          ) : null}
        </div>
      )}

      {/* Holiday Override Confirmation Modal (AT-03) */}
      <Dialog open={holidayConfirmOpen} onOpenChange={setHolidayConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Confirm Working Override on {gridQuery.data?.holiday_name ?? 'Off Day'}
            </DialogTitle>
            <DialogDescription>
              {workDate} is a scheduled off/holiday. {affectedWorkingCount} employees are marked
              Present or Half-day. Cancelling saves nothing.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4">
            <Textarea
              label="Override reason (required & audited)"
              value={holidayReason}
              onChange={(e) => setHolidayReason(e.target.value)}
              placeholder="e.g. Urgent dispatch shift approved by owner"
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setHolidayConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!holidayReason.trim()}
              isLoading={saveMutation.isPending}
              onClick={() =>
                saveMutation.mutate({ confirmHoliday: true, holidayReason: holidayReason.trim() })
              }
            >
              Confirm Override & Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
