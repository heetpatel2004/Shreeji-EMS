import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface KPIProps {
  label: string;
  value: string;
  badge?: 'estimate' | 'final';
  helper?: ReactNode;
  className?: string;
}

export function KPI({ label, value, badge, helper, className }: KPIProps) {
  return (
    <Card className={cn('p-5', className)}>
      <CardContent className="flex flex-col gap-2 p-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium text-text-muted">{label}</span>
          {badge ? <StatusBadge status={badge} /> : null}
        </div>
        <div className="num text-[32px] font-semibold leading-none tracking-tight text-text">
          {value}
        </div>
        {helper ? <div className="text-[12px] text-text-muted">{helper}</div> : null}
      </CardContent>
    </Card>
  );
}
