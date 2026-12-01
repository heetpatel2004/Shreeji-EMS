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
      className={cn('flex flex-col items-center justify-center gap-3 p-10 text-center', className)}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-subtle text-text-muted">
        <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={1.5} />
      </div>
      <div className="flex max-w-md flex-col gap-1">
        <h2 className="text-[16px] font-semibold text-text">{title}</h2>
        <p className="text-[13px] text-text-muted">{description}</p>
      </div>
      {action ? <div className="mt-1">{action}</div> : null}
    </Card>
  );
}
