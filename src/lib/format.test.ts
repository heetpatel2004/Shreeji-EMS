import { describe, expect, it } from 'vitest';
import { formatDate, formatINR, formatNumber } from '@/lib/format';

describe('formatINR', () => {
  it('formats standard Indian grouping with 2 decimals', () => {
    expect(formatINR('1234567')).toBe('₹12,34,567.00');
    expect(formatINR(1234567.5)).toBe('₹12,34,567.50');
    expect(formatINR('0')).toBe('₹0.00');
  });

  it('rounds half-up without floating point errors', () => {
    expect(formatINR('18769.235')).toBe('₹18,769.24');
    expect(formatINR('1000.004')).toBe('₹1,000.00');
  });

  it('formats negative values cleanly with leading minus sign', () => {
    expect(formatINR('-1234567.00')).toBe('-₹12,34,567.00');
    expect(formatINR(-500)).toBe('-₹500.00');
  });

  it('preserves precision for large decimal strings', () => {
    expect(formatINR('999999999999.99')).toBe('₹9,99,99,99,99,999.99');
  });
});

describe('formatDate', () => {
  it('formats YYYY-MM-DD business date strings without timezone shift', () => {
    expect(formatDate('2026-11-29')).toBe('29 Nov 2026');
    expect(formatDate('2026-01-05')).toBe('05 Jan 2026');
  });

  it('returns input unchanged when not a valid YYYY-MM-DD string', () => {
    expect(formatDate('')).toBe('');
    expect(formatDate('invalid')).toBe('invalid');
  });
});

describe('formatNumber', () => {
  it('formats integers and decimals with Indian grouping', () => {
    expect(formatNumber(1234567)).toBe('12,34,567');
    expect(formatNumber('24.5')).toBe('24.5');
  });
});
