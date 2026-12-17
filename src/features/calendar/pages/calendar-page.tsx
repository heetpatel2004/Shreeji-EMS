import { CalendarOff, History, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
  PageHeader,
  PermissionGate,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  useToast,
} from '@/components/ui';
import { callApiRpc } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

interface CalendarDayInfo {
  date: string;
  weekday: number;
  is_scheduled: boolean;
  holiday: {
    id: string;
    name: string;
    kind: 'public' | 'company' | 'exception';
    reason: string;
    is_working_override: boolean;
  } | null;
}

interface CalendarMonthResponse {
  month: string;
  days: CalendarDayInfo[];
  versions: Array<{ version: number; created_at: string; change_note: string }>;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function CalendarPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [month, setMonth] = useState(() => todayInBusinessTZ().slice(0, 7));
  const [versionsOpen, setVersionsOpen] = useState(false);

  const [holidayDialogOpen, setHolidayDialogOpen] = useState(false);
  const [holidayDate, setHolidayDate] = useState(() => todayInBusinessTZ());
  const [holidayName, setHolidayName] = useState('');
  const [holidayKind, setHolidayKind] = useState<'public' | 'company' | 'exception'>('public');
  const [holidayReason, setHolidayReason] = useState('');
  const [isWorkingOverride, setIsWorkingOverride] = useState(false);

  const [removeDate, setRemoveDate] = useState<string | null>(null);
  const [removeReason, setRemoveReason] = useState('');

  const [weeklyOffOpen, setWeeklyOffOpen] = useState(false);
  const [weeklyOffDay, setWeeklyOffDay] = useState('4');
  const [weeklyOffFrom, setWeeklyOffFrom] = useState(() => todayInBusinessTZ());
  const [weeklyOffReason, setWeeklyOffReason] = useState('');

  const calQuery = useQuery({
    queryKey: ['calendar-month', month],
    queryFn: () => callApiRpc<CalendarMonthResponse>('calendar_month', { p_month: month }),
  });

  const upsertMutation = useMutation({
    mutationFn: () =>
      callApiRpc('upsert_holiday', {
        p_date: holidayDate,
        p_name: holidayName.trim(),
        p_kind: holidayKind,
        p_reason: holidayReason.trim(),
        p_is_working_override: isWorkingOverride,
      }),
    onSuccess: () => {
      notify({ title: 'Holiday saved & calendar versioned', tone: 'success' });
      setHolidayDialogOpen(false);
      setHolidayName('');
      setHolidayReason('');
      void queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-preflight'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-attendance'] });
    },
    onError: (err) => {
      notify({
        title: 'Failed to save holiday',
        description: err instanceof Error ? err.message : 'Unable to save holiday.',
        tone: 'danger',
      });
    },
  });

  const removeMutation = useMutation({
    mutationFn: () => {
      if (!removeDate) throw new Error('No date selected');
      return callApiRpc('remove_holiday', {
        p_date: removeDate,
        p_reason: removeReason.trim(),
      });
    },
    onSuccess: () => {
      notify({ title: 'Holiday removed', tone: 'success' });
      setRemoveDate(null);
      setRemoveReason('');
      void queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-preflight'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-attendance'] });
    },
    onError: (err) => {
      notify({
        title: 'Failed to remove holiday',
        description: err instanceof Error ? err.message : 'Unable to remove holiday.',
        tone: 'danger',
      });
    },
  });

  const weeklyOffMutation = useMutation({
    mutationFn: () =>
      callApiRpc('set_weekly_off', {
        p_weekday: Number(weeklyOffDay),
        p_effective_from: weeklyOffFrom,
        p_reason: weeklyOffReason.trim(),
      }),
    onSuccess: () => {
      notify({ title: 'Weekly off updated & calendar versioned', tone: 'success' });
      setWeeklyOffOpen(false);
      setWeeklyOffReason('');
      void queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-preflight'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-attendance'] });
    },
    onError: (err) => {
      notify({
        title: 'Failed to update weekly off',
        description: err instanceof Error ? err.message : 'Unable to update weekly off.',
        tone: 'danger',
      });
    },
  });

  const days = calQuery.data?.days ?? [];
  const firstWeekday = days[0]?.weekday ?? 0;
  const holidays = days.filter((d) => d.holiday !== null);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Schedule & Holidays"
        title="Holiday Calendar"
        description="Thursday is the default weekly off (D-14). All changes create a new calendar version."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <input
              aria-label="Select month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="h-10 flex-1 rounded-[var(--radius-input)] border border-border bg-surface px-3 font-mono text-[13px] text-text shadow-[var(--shadow-control)] sm:h-9 sm:flex-none"
            />
            <Button variant="secondary" onClick={() => setVersionsOpen(true)}>
              <History className="h-4 w-4" strokeWidth={1.5} />
              Versions
            </Button>
            <PermissionGate permission="calendar.manage">
              <Button variant="secondary" onClick={() => setWeeklyOffOpen(true)}>
                Weekly Off Rule
              </Button>
              <Button variant="primary" onClick={() => setHolidayDialogOpen(true)}>
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                Add Holiday
              </Button>
            </PermissionGate>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2.5 rounded-[var(--radius-card)] border border-border bg-surface px-3.5 py-2.5 text-[12px] text-text-muted shadow-[var(--shadow-card)]">
        <StatusBadge status="holiday" labelOverride="Weekly Off / Holiday" />
        <Badge tone="accent">Working Override</Badge>
        <Badge tone="neutral">Scheduled Working Day</Badge>
      </div>

      {calQuery.isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Month Grid — {month}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-[0.03em] text-text-muted sm:gap-1.5 sm:text-[12px]">
                {WEEKDAY_NAMES.map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-1.5">
                {Array.from({ length: firstWeekday }).map((_, i) => (
                  <div
                    key={`pad-${i}`}
                    className="min-h-[54px] rounded-[var(--radius-badge)] sm:h-20"
                  />
                ))}
                {days.map((day) => {
                  const isThu = day.weekday === 4;
                  const isOff = !day.is_scheduled;
                  return (
                    <div
                      key={day.date}
                      className={cn(
                        'flex min-h-[54px] flex-col justify-between rounded-[var(--radius-badge)] border p-1 text-[11px] sm:h-20 sm:p-2 sm:text-[12px]',
                        isOff
                          ? 'border-border bg-surface-subtle text-text-muted'
                          : 'border-border bg-surface text-text',
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="num font-mono font-medium">{day.date.slice(-2)}</span>
                        {isThu && !day.holiday ? (
                          <span className="text-[10px] text-text-muted">Off</span>
                        ) : null}
                      </div>
                      {day.holiday ? (
                        <Badge
                          tone={day.holiday.is_working_override ? 'accent' : 'warning'}
                          className="truncate px-1.5 text-[10px]"
                        >
                          {day.holiday.name}
                        </Badge>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Holidays in {month}</CardTitle>
              <CardDescription>{holidays.length} entries</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {holidays.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center text-[13px] text-text-muted">
                  <CalendarOff className="h-5 w-5" strokeWidth={1.5} />
                  <span>No holidays recorded in this month.</span>
                </div>
              ) : (
                holidays.map((d) =>
                  d.holiday ? (
                    <div
                      key={d.date}
                      className="flex items-start justify-between gap-2 rounded-[var(--radius-badge)] border border-border p-3 text-[13px]"
                    >
                      <div>
                        <div className="font-medium text-text">{d.holiday.name}</div>
                        <div className="font-mono text-[12px] text-text-muted">
                          {formatDate(d.date)} · {d.holiday.kind}
                        </div>
                      </div>
                      <PermissionGate permission="calendar.manage">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove ${d.holiday.name}`}
                          onClick={() => setRemoveDate(d.date)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger" strokeWidth={1.5} />
                        </Button>
                      </PermissionGate>
                    </div>
                  ) : null,
                )
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Add / Edit Holiday Dialog */}
      <Dialog open={holidayDialogOpen} onOpenChange={setHolidayDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add / Update Holiday</DialogTitle>
            <DialogDescription>
              Blocked automatically if the date falls inside a finalized payroll period.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <DatePicker label="Date (IST)" value={holidayDate} onChange={setHolidayDate} />
            <Input
              label="Holiday Name"
              value={holidayName}
              onChange={(e) => setHolidayName(e.target.value)}
              placeholder="e.g. Diwali"
            />
            <Select
              label="Kind"
              value={holidayKind}
              onChange={(e) => setHolidayKind(e.target.value as 'public' | 'company' | 'exception')}
              options={[
                { value: 'public', label: 'Public Holiday' },
                { value: 'company', label: 'Company Holiday' },
                { value: 'exception', label: 'Exception / Working Override' },
              ]}
            />
            <label className="flex cursor-pointer items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={isWorkingOverride}
                onChange={(e) => setIsWorkingOverride(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              <span>Working override (turns a weekly off into a scheduled working day)</span>
            </label>
            <Textarea
              label="Reason"
              value={holidayReason}
              onChange={(e) => setHolidayReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setHolidayDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!holidayName.trim() || !holidayReason.trim()}
              isLoading={upsertMutation.isPending}
              onClick={() => upsertMutation.mutate()}
            >
              Save Holiday
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove Holiday Dialog */}
      <Dialog
        open={Boolean(removeDate)}
        onOpenChange={(open) => {
          if (!open) setRemoveDate(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove Holiday ({removeDate})</DialogTitle>
            <DialogDescription>Provide a reason for removing this holiday.</DialogDescription>
          </DialogHeader>
          <div className="mt-4">
            <Textarea
              label="Reason"
              value={removeReason}
              onChange={(e) => setRemoveReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRemoveDate(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!removeReason.trim()}
              isLoading={removeMutation.isPending}
              onClick={() => removeMutation.mutate()}
            >
              Remove Holiday
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Version History Drawer */}
      <Drawer open={versionsOpen} onOpenChange={setVersionsOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Calendar Version History</DrawerTitle>
            <DrawerDescription>
              Snapshots frozen into payroll periods upon finalization.
            </DrawerDescription>
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-3">
            {(calQuery.data?.versions ?? []).map((v) => (
              <div
                key={v.version}
                className="rounded-[var(--radius-badge)] border border-border p-3 text-[13px]"
              >
                <div className="font-mono font-semibold">Version v{v.version}</div>
                <div className="text-text-muted">{v.change_note}</div>
              </div>
            ))}
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {/* Weekly Off Rule Dialog */}
      <Dialog open={weeklyOffOpen} onOpenChange={setWeeklyOffOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Weekly Off Day</DialogTitle>
            <DialogDescription>
              Takes effect from the selected date forward without modifying past finalized periods.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Select
              label="Weekly Off Weekday"
              value={weeklyOffDay}
              onChange={(e) => setWeeklyOffDay(e.target.value)}
              options={WEEKDAY_NAMES.map((name, idx) => ({ value: String(idx), label: name }))}
            />
            <DatePicker
              label="Effective From (IST)"
              value={weeklyOffFrom}
              onChange={setWeeklyOffFrom}
            />
            <Textarea
              label="Reason (required)"
              value={weeklyOffReason}
              onChange={(e) => setWeeklyOffReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setWeeklyOffOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!weeklyOffReason.trim()}
              isLoading={weeklyOffMutation.isPending}
              onClick={() => weeklyOffMutation.mutate()}
            >
              Save Weekly Off
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
