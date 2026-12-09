import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  HelpCircle,
  TrendingUp,
  XCircle,
} from 'lucide-react';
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
import type { AttendanceAnalyticsSummary, DailyAttendancePoint } from '@/features/dashboard/types';
import { formatDate } from '@/lib/format';

type TrendMode = 'counts' | 'rate';
type BreakdownKey = 'present' | 'half_day' | 'absent' | 'unmarked';

const CHART_WIDTH = 640;
const CHART_HEIGHT = 200;
const PAD_LEFT = 38;
const PAD_RIGHT = 14;
const PAD_TOP = 14;
const PAD_BOTTOM = 28;
const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

function formatShortTick(dateStr: string): string {
  const parts = dateStr.split('-');
  return `${parts[2] ?? ''}/${parts[1] ?? ''}`;
}

export function AttendanceTrendChart({
  days,
  start,
  end,
}: {
  days: DailyAttendancePoint[];
  start: string;
  end: string;
}) {
  const [mode, setMode] = useState<TrendMode>('counts');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const defaultDay =
    [...days]
      .reverse()
      .find((d) => d.present_count + d.half_day_count + d.absent_count > 0 || d.is_scheduled) ??
    days[days.length - 1];

  const activeDay = days.find((d) => d.work_date === selectedDate) ?? defaultDay ?? null;

  const maxStaffCount = Math.max(
    1,
    ...days.map((d) => d.present_count + d.half_day_count + d.absent_count + d.unmarked_count),
  );
  const yCeiling = Math.max(4, Math.ceil(maxStaffCount / 4) * 4);
  const stepWidth = days.length > 0 ? PLOT_WIDTH / days.length : PLOT_WIDTH;
  const barWidth = Math.max(6, Math.min(26, stepWidth * 0.62));
  const tickInterval = days.length <= 10 ? 1 : days.length <= 18 ? 2 : 5;

  const ratePoints = days
    .map((day, idx) => {
      if (day.attendance_rate_pct === null) return null;
      const x = PAD_LEFT + stepWidth * idx + stepWidth / 2;
      const clamped = Math.max(0, Math.min(100, day.attendance_rate_pct));
      const y = PAD_TOP + PLOT_HEIGHT - (clamped / 100) * PLOT_HEIGHT;
      return { day, x, y, rate: clamped };
    })
    .filter((pt): pt is { day: DailyAttendancePoint; x: number; y: number; rate: number } =>
      Boolean(pt),
    );

  const linePath = ratePoints
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const firstRatePt = ratePoints[0];
  const lastRatePt = ratePoints[ratePoints.length - 1];
  const areaPath =
    firstRatePt && lastRatePt && ratePoints.length > 1
      ? `${linePath} L ${lastRatePt.x.toFixed(1)} ${(PAD_TOP + PLOT_HEIGHT).toFixed(1)} L ${firstRatePt.x.toFixed(1)} ${(PAD_TOP + PLOT_HEIGHT).toFixed(1)} Z`
      : '';

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Daily Attendance Trend</CardTitle>
          <CardDescription>
            {formatDate(start)} – {formatDate(end)} · Click or hover a day to inspect records
          </CardDescription>
        </div>

        <div className="inline-flex rounded-[var(--radius-input)] border border-border bg-surface-subtle p-0.5">
          <Button
            type="button"
            size="sm"
            variant={mode === 'counts' ? 'primary' : 'ghost'}
            aria-pressed={mode === 'counts'}
            onClick={() => setMode('counts')}
          >
            <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.5} />
            Headcount
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === 'rate' ? 'primary' : 'ghost'}
            aria-pressed={mode === 'rate'}
            onClick={() => setMode('rate')}
          >
            <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.5} />
            Rate %
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {days.length === 0 ? (
          <p className="py-10 text-center text-[13px] text-text-muted">
            No attendance calendar days in this range.
          </p>
        ) : (
          <>
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                role="img"
                aria-label={`Daily attendance ${mode === 'counts' ? 'headcount bars' : 'rate percentage'} from ${start} to ${end}`}
                className="h-52 w-full min-w-[420px] select-none"
              >
                {[0, 0.5, 1].map((ratio) => {
                  const y = PAD_TOP + PLOT_HEIGHT - ratio * PLOT_HEIGHT;
                  const label =
                    mode === 'counts'
                      ? String(Math.round(yCeiling * ratio))
                      : `${Math.round(ratio * 100)}%`;
                  return (
                    <g key={ratio}>
                      <line
                        x1={PAD_LEFT}
                        x2={CHART_WIDTH - PAD_RIGHT}
                        y1={y}
                        y2={y}
                        stroke="var(--border)"
                        strokeDasharray={ratio === 0 ? undefined : '3 3'}
                        strokeWidth={1}
                      />
                      <text
                        x={PAD_LEFT - 6}
                        y={y + 4}
                        textAnchor="end"
                        fill="var(--text-muted)"
                        fontSize={10}
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}

                {mode === 'rate' && areaPath ? (
                  <path d={areaPath} fill="var(--accent-soft)" opacity={0.85} />
                ) : null}

                {days.map((day, idx) => {
                  const slotX = PAD_LEFT + idx * stepWidth;
                  const centerX = slotX + stepWidth / 2;
                  const isActive = activeDay?.work_date === day.work_date;
                  const showTick = idx === 0 || idx === days.length - 1 || idx % tickInterval === 0;

                  const presentH = (day.present_count / yCeiling) * PLOT_HEIGHT;
                  const halfH = (day.half_day_count / yCeiling) * PLOT_HEIGHT;
                  const absentH = (day.absent_count / yCeiling) * PLOT_HEIGHT;
                  const unmarkedH = (day.unmarked_count / yCeiling) * PLOT_HEIGHT;

                  const yPresent = PAD_TOP + PLOT_HEIGHT - presentH;
                  const yHalf = yPresent - halfH;
                  const yAbsent = yHalf - absentH;
                  const yUnmarked = yAbsent - unmarkedH;

                  return (
                    <g
                      key={day.work_date}
                      tabIndex={0}
                      role="button"
                      aria-label={`${day.work_date}: Present ${day.present_count}, Half day ${day.half_day_count}, Absent ${day.absent_count}, Unmarked ${day.unmarked_count}`}
                      className="cursor-pointer focus:outline-none"
                      onMouseEnter={() => setSelectedDate(day.work_date)}
                      onFocus={() => setSelectedDate(day.work_date)}
                      onClick={() => setSelectedDate(day.work_date)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedDate(day.work_date);
                        }
                      }}
                    >
                      <rect
                        x={slotX + 1}
                        y={PAD_TOP}
                        width={Math.max(4, stepWidth - 2)}
                        height={PLOT_HEIGHT}
                        rx={3}
                        fill={
                          isActive
                            ? 'var(--accent-soft)'
                            : !day.is_scheduled
                              ? 'var(--surface-subtle)'
                              : 'transparent'
                        }
                        opacity={isActive ? 0.65 : !day.is_scheduled ? 0.7 : 0}
                      />

                      {mode === 'counts' ? (
                        <g>
                          {day.present_count > 0 ? (
                            <rect
                              x={centerX - barWidth / 2}
                              y={yPresent}
                              width={barWidth}
                              height={presentH}
                              rx={2}
                              fill="var(--success)"
                            />
                          ) : null}
                          {day.half_day_count > 0 ? (
                            <rect
                              x={centerX - barWidth / 2}
                              y={yHalf}
                              width={barWidth}
                              height={halfH}
                              fill="var(--warning)"
                            />
                          ) : null}
                          {day.absent_count > 0 ? (
                            <rect
                              x={centerX - barWidth / 2}
                              y={yAbsent}
                              width={barWidth}
                              height={absentH}
                              fill="var(--danger)"
                            />
                          ) : null}
                          {day.unmarked_count > 0 ? (
                            <rect
                              x={centerX - barWidth / 2}
                              y={yUnmarked}
                              width={barWidth}
                              height={unmarkedH}
                              rx={2}
                              fill="var(--neutral-status)"
                              opacity={0.35}
                            />
                          ) : null}
                        </g>
                      ) : isActive && day.attendance_rate_pct !== null ? (
                        <line
                          x1={centerX}
                          x2={centerX}
                          y1={PAD_TOP}
                          y2={PAD_TOP + PLOT_HEIGHT}
                          stroke="var(--accent)"
                          strokeDasharray="2 2"
                          strokeWidth={1}
                        />
                      ) : null}

                      {showTick ? (
                        <text
                          x={centerX}
                          y={CHART_HEIGHT - 8}
                          textAnchor="middle"
                          fill={isActive ? 'var(--text)' : 'var(--text-muted)'}
                          fontWeight={isActive ? 600 : 400}
                          fontSize={10}
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                          {formatShortTick(day.work_date)}
                        </text>
                      ) : null}
                    </g>
                  );
                })}

                {mode === 'rate' && linePath ? (
                  <>
                    <path
                      d={linePath}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth={2.25}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {ratePoints.map((pt) => {
                      const isActive = activeDay?.work_date === pt.day.work_date;
                      return (
                        <circle
                          key={pt.day.work_date}
                          cx={pt.x}
                          cy={pt.y}
                          r={isActive ? 5 : 3.25}
                          fill={isActive ? 'var(--accent)' : 'var(--surface)'}
                          stroke="var(--accent)"
                          strokeWidth={2}
                          className="cursor-pointer"
                          onMouseEnter={() => setSelectedDate(pt.day.work_date)}
                          onClick={() => setSelectedDate(pt.day.work_date)}
                        />
                      );
                    })}
                  </>
                ) : null}
              </svg>
            </div>

            {/* Interactive Day Inspector */}
            {activeDay ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border bg-surface-subtle px-3.5 py-2.5 text-[12px]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-text">
                    {formatDate(activeDay.work_date)}
                  </span>
                  <Badge tone={activeDay.is_scheduled ? 'neutral' : 'accent'}>
                    {activeDay.holiday_name
                      ? activeDay.holiday_name
                      : activeDay.is_scheduled
                        ? 'Working Day'
                        : 'Weekly Off'}
                  </Badge>
                  <span className="tabular-nums text-success">
                    Present: <strong>{activeDay.present_count}</strong>
                  </span>
                  <span className="tabular-nums text-warning">
                    Half: <strong>{activeDay.half_day_count}</strong>
                  </span>
                  <span className="tabular-nums text-danger">
                    Absent: <strong>{activeDay.absent_count}</strong>
                  </span>
                  <span className="tabular-nums text-text-muted">
                    Unmarked: <strong>{activeDay.unmarked_count}</strong>
                  </span>
                  {activeDay.attendance_rate_pct !== null ? (
                    <span className="tabular-nums font-semibold text-accent">
                      Rate: {activeDay.attendance_rate_pct}%
                    </span>
                  ) : null}
                </div>
                <Link
                  to={`/attendance/daily?date=${activeDay.work_date}`}
                  className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                >
                  Open Daily Grid
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
              </div>
            ) : null}

            {/* Legend (never color-only) */}
            <div className="flex flex-wrap items-center gap-4 text-[12px] text-text-muted">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" strokeWidth={1.75} />
                Present
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-warning" strokeWidth={1.75} />
                Half Day
              </span>
              <span className="inline-flex items-center gap-1.5">
                <XCircle className="h-3.5 w-3.5 text-danger" strokeWidth={1.75} />
                Absent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <HelpCircle className="h-3.5 w-3.5 text-text-muted" strokeWidth={1.75} />
                Unmarked
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function AttendanceBreakdownCard({ summary }: { summary: AttendanceAnalyticsSummary }) {
  const [activeKey, setActiveKey] = useState<BreakdownKey | null>(null);

  const slices: Array<{
    key: BreakdownKey;
    label: string;
    count: number;
    stroke: string;
    textClass: string;
    Icon: typeof CheckCircle2;
  }> = [
    {
      key: 'present',
      label: 'Present',
      count: summary.present_count,
      stroke: 'var(--success)',
      textClass: 'text-success',
      Icon: CheckCircle2,
    },
    {
      key: 'half_day',
      label: 'Half Day',
      count: summary.half_day_count,
      stroke: 'var(--warning)',
      textClass: 'text-warning',
      Icon: Clock,
    },
    {
      key: 'absent',
      label: 'Absent',
      count: summary.absent_count,
      stroke: 'var(--danger)',
      textClass: 'text-danger',
      Icon: XCircle,
    },
    {
      key: 'unmarked',
      label: 'Unmarked',
      count: summary.unmarked_count,
      stroke: 'var(--border)',
      textClass: 'text-text-muted',
      Icon: HelpCircle,
    },
  ];

  const totalSlots = slices.reduce((acc, s) => acc + s.count, 0);
  const radius = 62;
  const circumference = 2 * Math.PI * radius;

  const segments = slices.reduce<
    Array<(typeof slices)[number] & { len: number; offset: number; sharePct: number }>
  >((acc, slice) => {
    const sharePct = totalSlots > 0 ? Math.round((slice.count / totalSlots) * 1000) / 10 : 0;
    const len = totalSlots > 0 ? (slice.count / totalSlots) * circumference : 0;
    const prevOffset = acc.reduce((sum, item) => sum + item.len, 0);
    acc.push({ ...slice, len, offset: prevOffset, sharePct });
    return acc;
  }, []);

  const activeSlice = segments.find((s) => s.key === activeKey) ?? null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Status Breakdown</CardTitle>
        {/* <CardDescription>Click or hover a segment to inspect period attendance mix</CardDescription> */}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col">
          <div className="relative h-36 w-36 shrink-0">
            <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
              <circle
                cx={80}
                cy={80}
                r={radius}
                fill="none"
                stroke="var(--surface-subtle)"
                strokeWidth={16}
              />
              {segments.map((seg) =>
                seg.len > 0 ? (
                  <circle
                    key={seg.key}
                    cx={80}
                    cy={80}
                    r={radius}
                    fill="none"
                    stroke={seg.stroke}
                    strokeWidth={activeKey === seg.key ? 20 : 16}
                    strokeDasharray={`${seg.len} ${circumference}`}
                    strokeDashoffset={-seg.offset}
                    className="cursor-pointer transition-all duration-[var(--duration-fast)]"
                    onMouseEnter={() => setActiveKey(seg.key)}
                    onMouseLeave={() => setActiveKey(null)}
                    onClick={() => setActiveKey((prev) => (prev === seg.key ? null : seg.key))}
                  />
                ) : null,
              )}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[22px] font-semibold leading-tight tabular-nums text-text">
                {activeSlice ? `${activeSlice.sharePct}%` : `${summary.overall_attendance_pct}%`}
              </span>
              <span className="text-[11px] font-medium text-text-muted">
                {activeSlice ? activeSlice.label : 'Overall Rate'}
              </span>
            </div>
          </div>

          <div className="flex w-full flex-1 flex-col gap-1.5">
            {segments.map((seg) => {
              const Icon = seg.Icon;
              const isSelected = activeKey === seg.key;
              return (
                <button
                  key={seg.key}
                  type="button"
                  aria-label={`${seg.label}: ${seg.count} (${seg.sharePct}%)`}
                  aria-pressed={isSelected}
                  onMouseEnter={() => setActiveKey(seg.key)}
                  onMouseLeave={() => setActiveKey(null)}
                  onClick={() => setActiveKey((prev) => (prev === seg.key ? null : seg.key))}
                  className={`flex w-full items-center justify-between gap-3 rounded-[var(--radius-badge)] border px-3 py-1.5 text-left text-[12px] transition-colors ${
                    isSelected
                      ? 'border-accent bg-accent-soft/60'
                      : 'border-border bg-surface hover:bg-surface-subtle'
                  }`}
                >
                  <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium text-text">
                    <Icon className={`h-3.5 w-3.5 ${seg.textClass}`} strokeWidth={1.75} />
                    {seg.label}
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums text-text-muted">
                    <strong className="font-semibold text-text">{seg.count}</strong> ({seg.sharePct}
                    %)
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
          <div>
            <div className="text-[11px] text-text-muted">Scheduled</div>
            <div className="font-mono text-[14px] font-semibold tabular-nums text-text">
              {summary.scheduled_days}d
            </div>
          </div>
          <div>
            <div className="text-[11px] text-text-muted">Payable</div>
            <div className="font-mono text-[14px] font-semibold tabular-nums text-text">
              {summary.total_payable_days}d
            </div>
          </div>
          <div>
            <div className="text-[11px] text-text-muted">Holiday Work</div>
            <div className="font-mono text-[14px] font-semibold tabular-nums text-accent">
              {summary.holiday_override_count}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
