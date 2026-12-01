import Decimal from 'decimal.js';

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Applies Indian number grouping (##,##,###) to a non-negative integer digit string.
 */
function groupIndianDigits(intPart: string): string {
  if (intPart.length <= 3) {
    return intPart;
  }
  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}

/**
 * Formats a monetary value in Indian Rupees (en-IN grouping, 2 decimal places)
 * using Decimal arithmetic so precision is never lost to JS floats.
 */
export function formatINR(value: string | number | Decimal): string {
  const rounded = new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const isNegative = rounded.isNegative() && !rounded.isZero();
  const absFixed = rounded.abs().toFixed(2);
  const [intPart = '0', decPart = '00'] = absFixed.split('.');
  const formatted = `₹${groupIndianDigits(intPart)}.${decPart}`;
  return isNegative ? `-${formatted}` : formatted;
}

/**
 * Formats a YYYY-MM-DD business date string as "DD Mon YYYY" without JS Date timezone shifts.
 */
export function formatDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    return dateStr;
  }
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  const monthLabel = MONTHS[monthIdx];
  if (!year || !day || !monthLabel) {
    return dateStr;
  }
  return `${day} ${monthLabel} ${year}`;
}

/**
 * Formats an integer or decimal count using Indian grouping without float conversion.
 */
export function formatNumber(value: string | number | Decimal): string {
  const dec = new Decimal(value);
  const isNegative = dec.isNegative() && !dec.isZero();
  const str = dec.abs().toFixed();
  const [intPart = '0', decPart] = str.split('.');
  const grouped = groupIndianDigits(intPart);
  const result = decPart ? `${grouped}.${decPart}` : grouped;
  return isNegative ? `-${result}` : result;
}
