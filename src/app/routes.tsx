import { lazy, Suspense } from 'react';
import { Outlet, Route, Routes } from 'react-router';
import { AppShell } from '@/app/app-shell';
import { Skeleton } from '@/components/ui';
import {
  ForgotPasswordPage,
  LoginPage,
  MfaEnrollPage,
  MfaVerifyPage,
  RequireAuth,
  RequirePermission,
  ResetPasswordPage,
} from '@/features/auth';

const DesignShowcase = lazy(() =>
  import('@/app/design-showcase').then((m) => ({ default: m.DesignShowcase })),
);
const DashboardPage = lazy(() =>
  import('@/features/dashboard').then((m) => ({ default: m.DashboardPage })),
);
const UsersListPage = lazy(() =>
  import('@/features/users').then((m) => ({ default: m.UsersListPage })),
);
const UserDetailPage = lazy(() =>
  import('@/features/users').then((m) => ({ default: m.UserDetailPage })),
);
const RolesMatrixPage = lazy(() =>
  import('@/features/users').then((m) => ({ default: m.RolesMatrixPage })),
);
const AuditExplorerPage = lazy(() =>
  import('@/features/audit').then((m) => ({ default: m.AuditExplorerPage })),
);
const EmployeesListPage = lazy(() =>
  import('@/features/employees').then((m) => ({ default: m.EmployeesListPage })),
);
const EmployeeFormPage = lazy(() =>
  import('@/features/employees').then((m) => ({ default: m.EmployeeFormPage })),
);
const EmployeeDetailPage = lazy(() =>
  import('@/features/employees').then((m) => ({ default: m.EmployeeDetailPage })),
);
const EmployeeImportPage = lazy(() =>
  import('@/features/employees').then((m) => ({ default: m.EmployeeImportPage })),
);
const CalendarPage = lazy(() =>
  import('@/features/calendar').then((m) => ({ default: m.CalendarPage })),
);
const DailyAttendancePage = lazy(() =>
  import('@/features/attendance').then((m) => ({ default: m.DailyAttendancePage })),
);
const AttendanceSummaryPage = lazy(() =>
  import('@/features/attendance').then((m) => ({ default: m.AttendanceSummaryPage })),
);
const AdvancesListPage = lazy(() =>
  import('@/features/advances').then((m) => ({ default: m.AdvancesListPage })),
);
const AdvanceDetailPage = lazy(() =>
  import('@/features/advances').then((m) => ({ default: m.AdvanceDetailPage })),
);
const PayrollPeriodsPage = lazy(() =>
  import('@/features/payroll').then((m) => ({ default: m.PayrollPeriodsPage })),
);
const PayrollDetailPage = lazy(() =>
  import('@/features/payroll').then((m) => ({ default: m.PayrollDetailPage })),
);
const ReportsPage = lazy(() =>
  import('@/features/reports').then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import('@/features/settings').then((m) => ({ default: m.SettingsPage })),
);

function RouteLoader() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function ProtectedLayout() {
  return (
    <RequireAuth>
      <AppShell>
        <Suspense fallback={<RouteLoader />}>
          <Outlet />
        </Suspense>
      </AppShell>
    </RequireAuth>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      {/* Public Auth & MFA Routes */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/mfa/enroll" element={<MfaEnrollPage />} />
      <Route path="/mfa/verify" element={<MfaVerifyPage />} />

      {/* Dev-only design showcase */}
      {import.meta.env.DEV ? (
        <Route
          path="/_design"
          element={
            <AppShell>
              <Suspense fallback={<RouteLoader />}>
                <DesignShowcase />
              </Suspense>
            </AppShell>
          }
        />
      ) : null}

      {/* Protected App Routes */}
      <Route element={<ProtectedLayout />}>
        <Route path="/" element={<DashboardPage />} />

        <Route
          path="/employees"
          element={
            <RequirePermission permission="employees.read">
              <EmployeesListPage />
            </RequirePermission>
          }
        />
        <Route
          path="/employees/new"
          element={
            <RequirePermission permission="employees.write">
              <EmployeeFormPage />
            </RequirePermission>
          }
        />
        <Route
          path="/employees/import"
          element={
            <RequirePermission permission="employees.write">
              <EmployeeImportPage />
            </RequirePermission>
          }
        />
        <Route
          path="/employees/:id"
          element={
            <RequirePermission permission="employees.read">
              <EmployeeDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="/employees/:id/edit"
          element={
            <RequirePermission permission="employees.write">
              <EmployeeFormPage />
            </RequirePermission>
          }
        />

        <Route
          path="/calendar"
          element={
            <RequirePermission permission="attendance.read">
              <CalendarPage />
            </RequirePermission>
          }
        />
        <Route
          path="/attendance"
          element={
            <RequirePermission permission="attendance.read">
              <DailyAttendancePage />
            </RequirePermission>
          }
        />
        <Route
          path="/attendance/daily"
          element={
            <RequirePermission permission="attendance.read">
              <DailyAttendancePage />
            </RequirePermission>
          }
        />
        <Route
          path="/attendance/summary"
          element={
            <RequirePermission permission="attendance.read">
              <AttendanceSummaryPage />
            </RequirePermission>
          }
        />

        <Route
          path="/advances"
          element={
            <RequirePermission permission="advances.read">
              <AdvancesListPage />
            </RequirePermission>
          }
        />
        <Route
          path="/advances/:id"
          element={
            <RequirePermission permission="advances.read">
              <AdvanceDetailPage />
            </RequirePermission>
          }
        />

        <Route
          path="/payroll"
          element={
            <RequirePermission permission="payroll.read">
              <PayrollPeriodsPage />
            </RequirePermission>
          }
        />
        <Route
          path="/payroll/:id"
          element={
            <RequirePermission permission="payroll.read">
              <PayrollDetailPage />
            </RequirePermission>
          }
        />

        <Route
          path="/reports"
          element={
            <RequirePermission permission="payroll.read">
              <ReportsPage />
            </RequirePermission>
          }
        />

        <Route
          path="/users"
          element={
            <RequirePermission permission="users.manage">
              <UsersListPage />
            </RequirePermission>
          }
        />
        <Route
          path="/users/:id"
          element={
            <RequirePermission permission="users.manage">
              <UserDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="/roles"
          element={
            <RequirePermission permission="users.manage">
              <RolesMatrixPage />
            </RequirePermission>
          }
        />
        <Route
          path="/audit"
          element={
            <RequirePermission permission="audit.view">
              <AuditExplorerPage />
            </RequirePermission>
          }
        />
        <Route
          path="/settings"
          element={
            <RequirePermission permission="settings.manage">
              <SettingsPage />
            </RequirePermission>
          }
        />
      </Route>
    </Routes>
  );
}
