import { formatInTimeZone } from 'date-fns-tz';

export const BUSINESS_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns today's business date as YYYY-MM-DD in Asia/Kolkata.
 */
export function todayInBusinessTZ(now: Date = new Date()): string {
  return formatInTimeZone(now, BUSINESS_TIMEZONE, 'yyyy-MM-dd');
}

/**
 * Returns the first day (YYYY-MM-01) of the month containing a YYYY-MM-DD business date.
 */
export function monthStartInBusinessTZ(dateStr: string): string {
  return `${dateStr.slice(0, 7)}-01`;
}

/**
 * Shifts a YYYY-MM-DD business date by whole days without local timezone drift.
 */
export function shiftBusinessDate(dateStr: string, deltaDays: number): string {
  const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
  return formatInTimeZone(new Date(Date.UTC(y, m - 1, d + deltaDays)), 'UTC', 'yyyy-MM-dd');
}
