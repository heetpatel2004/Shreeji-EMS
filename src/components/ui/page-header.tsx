import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/**
 * Shared page header band with responsive action alignment and editorial typographic hierarchy.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  badge,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4',
        className,
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        {eyebrow ? (
          <div className="text-[11px] font-semibold tracking-[0.06em] uppercase text-accent">
            {eyebrow}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[22px] font-bold tracking-[-0.025em] text-text sm:text-[26px]">
            {title}
          </h1>
          {badge}
        </div>
        {description ? (
          <p className="text-[13px] leading-relaxed text-text-muted sm:text-[14px]">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
