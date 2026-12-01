import {
  AlertCircle,
  BadgeCheck,
  CalendarOff,
  CheckCircle2,
  CircleDashed,
  Clock,
  Eye,
  FileEdit,
  HelpCircle,
  Lock,
  ShieldCheck,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-neutral-status-soft text-neutral-status border-border',
  accent: 'bg-accent-soft text-accent border-accent/20',
  success: 'bg-success-soft text-success border-success/20',
  warning: 'bg-warning-soft text-warning border-warning/20',
  danger: 'bg-danger-soft text-danger border-danger/20',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  children: ReactNode;
}

export function Badge({ tone = 'neutral', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[var(--radius-badge)] border px-2 py-0.5 text-[12px] font-medium leading-4 whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export type StatusVariant =
  | 'present'
  | 'absent'
  | 'half-day'
  | 'unmarked'
  | 'holiday'
  | 'draft'
  | 'reviewed'
  | 'finalized'
  | 'partially-paid'
  | 'paid'
  | 'estimate'
  | 'final';

interface StatusConfig {
  label: string;
  tone: BadgeTone;
  Icon: LucideIcon;
}

const STATUS_MAP: Record<StatusVariant, StatusConfig> = {
  present: { label: 'Present', tone: 'success', Icon: CheckCircle2 },
  absent: { label: 'Absent', tone: 'danger', Icon: XCircle },
  'half-day': { label: 'Half-day', tone: 'warning', Icon: Clock },
  unmarked: { label: 'Unmarked', tone: 'neutral', Icon: HelpCircle },
  holiday: { label: 'Holiday', tone: 'neutral', Icon: CalendarOff },
  draft: { label: 'Draft', tone: 'neutral', Icon: FileEdit },
  reviewed: { label: 'Reviewed', tone: 'warning', Icon: Eye },
  finalized: { label: 'Finalized', tone: 'success', Icon: Lock },
  'partially-paid': { label: 'Partially paid', tone: 'warning', Icon: CircleDashed },
  paid: { label: 'Paid', tone: 'success', Icon: BadgeCheck },
  estimate: { label: 'Estimate', tone: 'warning', Icon: AlertCircle },
  final: { label: 'Final', tone: 'accent', Icon: ShieldCheck },
};

export interface StatusBadgeProps {
  status: StatusVariant;
  labelOverride?: string;
  className?: string;
}

/**
 * Status is never colour-only: every badge renders an icon, text label, and token colour.
 */
export function StatusBadge({ status, labelOverride, className }: StatusBadgeProps) {
  const { label, tone, Icon } = STATUS_MAP[status];
  return (
    <Badge tone={tone} className={className}>
      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
      <span>{labelOverride ?? label}</span>
    </Badge>
  );
}
