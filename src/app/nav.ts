import {
  Banknote,
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  FileSearch,
  LayoutDashboard,
  Settings,
  Shield,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { PermissionKey } from '@/lib/permissions';

export interface NavItem {
  to: string;
  label: string;
  description: string;
  icon: LucideIcon;
  mobilePrimary?: boolean;
  requiredPermission?: PermissionKey;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    to: '/',
    label: 'Dashboard',
    description: 'KPIs, Action Inbox, and reconciliation overview.',
    icon: LayoutDashboard,
    mobilePrimary: true,
  },
  {
    to: '/employees',
    label: 'Employees',
    description: 'Employee directory, compensation rates, and CSV import.',
    icon: Users,
    mobilePrimary: true,
    requiredPermission: 'employees.read',
  },
  {
    to: '/attendance',
    label: 'Attendance',
    description: 'Daily keyboard-first attendance grid and period summaries.',
    icon: ClipboardCheck,
    mobilePrimary: true,
    requiredPermission: 'attendance.read',
  },
  {
    to: '/calendar',
    label: 'Calendar',
    description: 'Thursday weekly off schedule, holidays, and calendar versions.',
    icon: CalendarDays,
    requiredPermission: 'attendance.read',
  },
  {
    to: '/advances',
    label: 'Advances',
    description: 'Advance requests, disbursements, FIFO recovery ledger, and aging.',
    icon: Wallet,
    requiredPermission: 'advances.read',
  },
  {
    to: '/payroll',
    label: 'Payroll',
    description: 'Pre-flight checks, draft generation, finalization, and payments.',
    icon: Banknote,
    mobilePrimary: true,
    requiredPermission: 'payroll.read',
  },
  {
    to: '/reports',
    label: 'Reports',
    description: 'Attendance, payroll register, unpaid salary, and exports.',
    icon: BarChart3,
    requiredPermission: 'payroll.read',
  },
  {
    to: '/users',
    label: 'Users & Roles',
    description: 'Account invitations, role assignments, and permission matrix.',
    icon: Shield,
    requiredPermission: 'users.manage',
  },
  {
    to: '/audit',
    label: 'Audit',
    description: 'Append-only audit trail and field-level diff explorer.',
    icon: FileSearch,
    requiredPermission: 'audit.view',
  },
  {
    to: '/settings',
    label: 'Settings',
    description: 'Business profile, weekly off, rounding, and policy configuration.',
    icon: Settings,
    requiredPermission: 'settings.manage',
  },
];
