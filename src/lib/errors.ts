/**
 * Maps coded database/RPC error identifiers to user-safe display messages.
 */
const ERROR_MESSAGES: Record<string, string> = {
  CONFLICT: 'This record was modified by another user. Reload and review before saving.',
  PERIOD_LOCKED: 'This payroll period is finalized and locked against edits.',
  HOLIDAY_CONFIRM_REQUIRED:
    'Saving attendance on a holiday or weekly off requires explicit confirmation.',
  UNAUTHORIZED: 'You do not have permission to perform this action.',
};

export function mapAppError(code: string, fallback = 'An unexpected error occurred.'): string {
  return ERROR_MESSAGES[code] ?? fallback;
}
