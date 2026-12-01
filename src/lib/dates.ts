import { formatInTimeZone } from 'date-fns-tz';

export const BUSINESS_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns today's business date as YYYY-MM-DD in Asia/Kolkata.
 */
export function todayInBusinessTZ(now: Date = new Date()): string {
  return formatInTimeZone(now, BUSINESS_TIMEZONE, 'yyyy-MM-dd');
}
