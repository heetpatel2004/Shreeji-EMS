import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <Card
      className={cn(
        'flex flex-col items-center justify-center gap-3.5 p-6 text-center sm:p-10',
        className,
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-accent-soft/70 text-accent shadow-[var(--shadow-control)]">
        <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />
      </div>
      <div className="flex max-w-md flex-col gap-1">
        <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-text">{title}</h2>
        <p className="text-[13px] leading-relaxed text-text-muted">{description}</p>
      </div>
      {action ? <div className="mt-1">{action}</div> : null}
    </Card>
  );
}
