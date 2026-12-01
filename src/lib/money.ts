import Decimal from 'decimal.js';

/**
 * Parses a numeric or string monetary value into a Decimal instance.
 * Never uses JS floating-point arithmetic.
 */
export function parseMoney(value: string | number | Decimal): Decimal {
  return new Decimal(value);
}

/**
 * Rounds a Decimal to 2 decimal places using half-up rounding (PRD D-09).
 */
export function roundMoneyHalfUp(value: Decimal.Value): string {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}
