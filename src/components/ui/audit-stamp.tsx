import { formatInTimeZone } from 'date-fns-tz';
import { BUSINESS_TIMEZONE } from '@/lib/dates';

export interface AuditStampProps {
  createdAt?: string | null;
  createdBy?: string | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

function formatIST(ts: string): string {
  try {
    return `${formatInTimeZone(new Date(ts), BUSINESS_TIMEZONE, 'dd MMM yyyy, HH:mm')} IST`;
  } catch {
    return ts;
  }
}

export function AuditStamp({ createdAt, createdBy, updatedAt, updatedBy }: AuditStampProps) {
  if (!createdAt && !updatedAt) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-text-muted">
      {createdAt ? (
        <span>
          Created {formatIST(createdAt)}
          {createdBy ? ` by ${createdBy}` : ''}
        </span>
      ) : null}
      {updatedAt ? (
        <span>
          Last modified {formatIST(updatedAt)}
          {updatedBy ? ` by ${updatedBy}` : ''}
        </span>
      ) : null}
    </div>
  );
}
