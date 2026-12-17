import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type KPITone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral';

const KPI_ICON_TONES: Record<KPITone, string> = {
  accent: 'border-accent/20 bg-accent-soft text-accent',
  success: 'border-success/20 bg-success-soft text-success',
  warning: 'border-warning/20 bg-warning-soft text-warning',
  danger: 'border-danger/20 bg-danger-soft text-danger',
  neutral: 'border-border bg-surface-subtle text-[var(--text-secondary)]',
};

export interface KPIProps {
  label: string;
  value: string;
  badge?: 'estimate' | 'final';
  helper?: ReactNode;
  icon?: LucideIcon;
  tone?: KPITone;
  className?: string;
}

export function KPI({
  label,
  value,
  badge,
  helper,
  icon: Icon,
  tone = 'accent',
  className,
}: KPIProps) {
  return (
    <Card
      className={cn(
        'p-4 sm:p-5 transition-[border-color,box-shadow] duration-[var(--duration-fast)] hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-card-hover)]',
        className,
      )}
    >
      <CardContent className="flex flex-col gap-3 p-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {Icon ? (
              <span
                className={cn(
                  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-input)] border',
                  KPI_ICON_TONES[tone],
                )}
              >
                <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              </span>
            ) : null}
            <span className="truncate text-[12px] font-semibold tracking-[0.03em] uppercase text-text-muted">
              {label}
            </span>
          </div>
          {badge ? <StatusBadge status={badge} /> : null}
        </div>
        <div className="num text-[28px] sm:text-[32px] font-bold leading-none tracking-[-0.03em] text-text">
          {value}
        </div>
        {helper ? (
          <div className="border-t border-border/70 pt-2.5 text-[12px] font-medium text-[var(--text-secondary)]">
            {helper}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
