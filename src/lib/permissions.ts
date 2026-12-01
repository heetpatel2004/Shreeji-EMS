/**
 * Permission key constants matching TRD §6.1.
 * UI checks are convenience only; Postgres RLS & RPCs enforce authorization.
 */
export type PermissionKey =
  | 'employees.read'
  | 'employees.write'
  | 'employees.sensitive'
  | 'attendance.read'
  | 'attendance.write'
  | 'attendance.override_holiday'
  | 'advances.read'
  | 'advances.write'
  | 'advances.approve'
  | 'payroll.read'
  | 'payroll.prepare'
  | 'payroll.approve'
  | 'payment.record'
  | 'export.run'
  | 'audit.view'
  | 'salary.view'
  | 'users.manage'
  | 'settings.manage'
  | 'calendar.manage';

export function hasPermission(
  granted: ReadonlySet<string> | readonly string[],
  permission: PermissionKey,
): boolean {
  if ('has' in granted) {
    return granted.has(permission);
  }
  return granted.includes(permission);
}
