import { expect, test } from '@playwright/test';

test.describe('Full Website Interactive Workflows (Mocked Auth + RPCs)', () => {
  test('attendance submission shows in Employee Profile, payroll reviews/finalizes after date edit, and advance reversal dialog works', async ({
    page,
  }) => {
    let attendanceSavedToday = false;
    let periodEnd = '2099-12-31';
    let periodStatus: 'draft' | 'reviewed' | 'finalized' = 'draft';
    let periodVersion = 1;
    let advanceReversed = false;

    const jwtPayload = Buffer.from(
      JSON.stringify({
        sub: 'u-e2e',
        role: 'authenticated',
        aal: 'aal2',
        exp: 4102444800,
      }),
    ).toString('base64url');
    const mockJwt = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${jwtPayload}.sig`;

    await page.route('**/auth/v1/**', async (route) => {
      const url = route.request().url();
      const fulfill = (data: unknown) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(data),
        });
      if (url.includes('/token')) {
        return fulfill({
          access_token: mockJwt,
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: 4102444800,
          refresh_token: 'mock-refresh-token',
          user: {
            id: 'u-e2e',
            aud: 'authenticated',
            role: 'authenticated',
            email: 'owner@example.com',
          },
        });
      }
      if (url.includes('/user')) {
        return fulfill({
          id: 'u-e2e',
          aud: 'authenticated',
          role: 'authenticated',
          email: 'owner@example.com',
        });
      }
      return fulfill({});
    });

    await page.route('**/functions/v1/password-login', async (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: mockJwt,
          refresh_token: 'mock-refresh-token',
        }),
      }),
    );

    await page.route('**/rest/v1/rpc/*', async (route) => {
      const url = route.request().url();
      const fn = url.split('/rest/v1/rpc/')[1]?.split('?')[0] ?? '';

      const fulfill = (data: unknown) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(data),
        });

      switch (fn) {
        case 'me':
          return fulfill({
            id: 'u-e2e',
            login_id: 'USR-0001',
            email: '',
            display_name: 'Owner User',
            is_active: true,
            role_id: 'role-owner',
            role_name: 'owner',
            role_display_name: 'Owner',
            permissions: [
              'employees.read',
              'employees.write',
              'employees.sensitive',
              'attendance.read',
              'attendance.write',
              'attendance.override_holiday',
              'advances.read',
              'advances.write',
              'advances.approve',
              'payroll.read',
              'payroll.prepare',
              'payroll.approve',
              'payment.record',
              'export.run',
              'audit.view',
              'salary.view',
              'users.manage',
              'settings.manage',
              'calendar.manage',
            ],
            mfa_required: false,
            mfa_enrolled: false,
            aal: 'aal1',
            last_login_at: '2026-12-05T00:00:00Z',
          });
        case 'dashboard_attendance_analytics':
          return fulfill({
            start: '2026-12-01',
            end: '2026-12-09',
            daily_trend: [
              {
                work_date: '2026-12-08',
                is_scheduled: true,
                holiday_name: null,
                eligible_count: 1,
                present_count: 1,
                half_day_count: 0,
                absent_count: 0,
                unmarked_count: 0,
                holiday_override_count: 0,
                payable_days: '1.00',
                attendance_rate_pct: 100.0,
              },
              {
                work_date: '2026-12-09',
                is_scheduled: true,
                holiday_name: null,
                eligible_count: 1,
                present_count: attendanceSavedToday ? 1 : 0,
                half_day_count: 0,
                absent_count: 0,
                unmarked_count: attendanceSavedToday ? 0 : 1,
                holiday_override_count: 0,
                payable_days: attendanceSavedToday ? '1.00' : '0.00',
                attendance_rate_pct: attendanceSavedToday ? 100.0 : 0.0,
              },
            ],
            summary: {
              scheduled_days: 2,
              present_count: attendanceSavedToday ? 2 : 1,
              half_day_count: 0,
              absent_count: 0,
              unmarked_count: attendanceSavedToday ? 0 : 1,
              holiday_override_count: 0,
              total_payable_days: attendanceSavedToday ? '2.00' : '1.00',
              overall_attendance_pct: attendanceSavedToday ? 100.0 : 50.0,
            },
            total_employees_ranked: 1,
            top_employees: [
              {
                employee_id: 'e1',
                employee_code: 'EMP-0001',
                full_name: 'Rakesh Thakor',
                category: 'monthly',
                scheduled_days: 2,
                present_count: 2,
                half_day_count: 0,
                absent_count: 0,
                unmarked_count: 0,
                holiday_override_count: 0,
                payable_days: '2.00',
                streak_days: 2,
                attendance_pct: 100.0,
              },
            ],
            needs_attention: [],
          });
        case 'dashboard_summary':
          return fulfill({
            as_of_ist: '2026-12-04 13:55',
            period_start: '2026-12-01',
            period_end: periodEnd,
            is_estimate: periodStatus !== 'finalized',
            active_employees: { daily: 0, monthly: 1, total: 1 },
            today_attendance: {
              absent: 0,
              present: attendanceSavedToday ? 1 : 0,
              half_day: 0,
              unmarked: attendanceSavedToday ? 0 : 1,
              completion_pct: attendanceSavedToday ? 100.0 : 0.0,
            },
            estimated_payroll: '25000.00',
            upcoming_holidays: [],
            outstanding_advances: advanceReversed ? '0.00' : '150.00',
            unpaid_finalized_payroll: '0.00',
            action_inbox: [],
          });
        case 'attendance_grid':
          return fulfill({
            work_date: '2026-12-04',
            is_scheduled: true,
            is_holiday: false,
            holiday_name: null,
            weekday: 5,
            rows: [
              {
                employee_id: 'e1',
                employee_code: 'EMP-0001',
                full_name: 'Rakesh Thakor',
                category: 'monthly',
                attendance_id: attendanceSavedToday ? 'att-today' : null,
                status: attendanceSavedToday ? 'present' : null,
                row_version: attendanceSavedToday ? 1 : 0,
                on_off_day: false,
                override_reason: null,
              },
            ],
          });
        case 'save_attendance':
          attendanceSavedToday = true;
          return fulfill({ saved: 1 });
        case 'employee_detail':
          return fulfill({
            employee: {
              id: 'e1',
              employee_code: 'EMP-0001',
              full_name: 'Rakesh Thakor',
              phone: '9999999999',
              email: '',
              village: 'Karamsad',
              address: 'Main Road',
              photo_path: null,
              joining_date: '2026-12-02',
              exit_date: null,
              status: 'active',
              created_at: '2026-12-02T00:00:00Z',
              updated_at: '2026-12-04T00:00:00Z',
              row_version: 1,
            },
            compensation: [
              {
                id: 'c1',
                category: 'monthly',
                monthly_salary: '25000.00',
                daily_rate: null,
                effective_from: '2026-12-02',
                effective_to: null,
                reason: 'Initial joining',
              },
            ],
            private: null,
          });
        case 'employee_attendance_month':
          return fulfill({
            employee_id: 'e1',
            month: '2026-12',
            period_start: '2026-12-01',
            period_end: '2026-12-31',
            summary: {
              present_count: attendanceSavedToday ? 1 : 0,
              half_day_count: 0,
              absent_count: 0,
              unmarked_scheduled_count: 0,
              scheduled_days: 1,
              payable_days: attendanceSavedToday ? '1.00' : '0.00',
            },
            days: [
              {
                work_date: '2026-12-04',
                weekday: 5,
                is_scheduled: true,
                holiday_name: null,
                in_employment: true,
                attendance_id: attendanceSavedToday ? 'att-today' : null,
                status: attendanceSavedToday ? 'present' : 'unmarked',
                day_factor: attendanceSavedToday ? '1.00' : '0.00',
                on_off_day: false,
                override_reason: null,
                row_version: attendanceSavedToday ? 1 : 0,
              },
            ],
          });
        case 'advance_ledger':
          return fulfill({
            rows: [
              {
                id: 'adv1',
                reference: 'ADV-2026-00001',
                employee_id: 'e1',
                employee_code: 'EMP-0001',
                full_name: 'Rakesh Thakor',
                amount: '150.00',
                recovered: '0.00',
                outstanding: advanceReversed ? '0.00' : '150.00',
                requested_on: '2026-12-02',
                disbursed_on: '2026-12-02',
                method: 'cash',
                disbursement_ref: 'CASH-1',
                status: advanceReversed ? 'reversed' : 'disbursed',
                notes: 'Medical',
                age_days: 2,
                row_version: advanceReversed ? 2 : 1,
              },
            ],
            total: 1,
            page: 1,
            page_size: 200,
            totals: {
              original: '150.00',
              recovered: '0.00',
              outstanding: advanceReversed ? '0.00' : '150.00',
              bucket_0_30: advanceReversed ? '0.00' : '150.00',
              bucket_31_60: '0.00',
              bucket_61_90: '0.00',
              bucket_90_plus: '0.00',
            },
          });
        case 'employee_advance_plan':
          return fulfill(null);
        case 'employee_payroll_history':
          return fulfill([]);
        case 'employee_documents_list':
          return fulfill([]);
        case 'employee_timeline':
          return fulfill([]);
        case 'payroll_register':
          return fulfill({
            period: {
              id: 'p1',
              label: '2026-12',
              period_start: '2026-12-01',
              period_end: periodEnd,
              status: periodStatus,
              calendar_version: 1,
              row_version: periodVersion,
            },
            rows: [
              {
                payroll_item_id: 'pi1',
                employee_id: 'e1',
                employee_code: 'EMP-0001',
                full_name: 'Rakesh Thakor',
                current_revision: 1,
                status: periodStatus === 'finalized' ? 'finalized' : 'calculated',
                category: 'monthly',
                scheduled_days: 3,
                payable_days: '3.00',
                gross: '2777.78',
                recovery: '150.00',
                net: '2627.78',
                paid_amount: '0.00',
                outstanding_amount: '2627.78',
                blocking_issues: periodEnd > '2026-12-04' ? ['24 unmarked scheduled day(s)'] : [],
                warnings: [],
              },
            ],
            totals: {
              gross: '2777.78',
              recovery: '150.00',
              net: '2627.78',
              paid_amount: '0.00',
              outstanding_amount: '2627.78',
            },
          });
        case 'preflight_check':
          return fulfill({
            period_id: 'p1',
            blocking_count: periodEnd > '2026-12-04' ? 1 : 0,
            warning_count: 0,
            issues:
              periodEnd > '2026-12-04'
                ? [
                    {
                      type: 'missing_attendance',
                      severity: 'blocking',
                      message: 'Rakesh Thakor (EMP-0001) missing attendance on 2026-12-06',
                      link: '/attendance/daily?date=2026-12-06',
                    },
                  ]
                : [],
          });
        case 'update_payroll_period':
          periodEnd = '2026-12-04';
          periodVersion = 2;
          return fulfill({ id: 'p1', period_end: periodEnd, row_version: periodVersion });
        case 'mark_reviewed':
          periodStatus = 'reviewed';
          return fulfill({ id: 'p1', status: 'reviewed' });
        case 'finalize_payroll':
          periodStatus = 'finalized';
          return fulfill({ id: 'p1', status: 'finalized' });
        case 'reverse_advance':
          advanceReversed = true;
          return fulfill({ id: 'adv1', status: 'reversed' });
        case 'attendance_summary':
          return fulfill({
            start: '2026-12-01',
            end: '2026-12-04',
            scheduled_days: 3,
            rows: [],
            totals: {
              present_count: 2,
              half_day_count: 0,
              absent_count: 0,
              missing_count: 0,
              holiday_override_count: 0,
              payable_days: '2.00',
            },
          });
        case 'calendar_month':
          return fulfill({
            month: '2026-12',
            days: [],
            versions: [],
          });
        case 'list_report_presets':
          return fulfill([]);
        case 'report_run':
          return fulfill({
            report: 'attendance_consolidated',
            generated_at_ist: '2026-12-06 10:30:00',
            rows: [
              {
                employee_id: 'e1-hidden',
                absent_count: 0,
                category: 'monthly',
                employee_code: 'EMP-0001',
                full_name: 'Rakesh Thakor',
                half_day_count: 0,
                holiday_override_count: 0,
                missing_count: 0,
                payable_days: '3.00',
                present_count: 3,
              },
            ],
            totals: {
              payable_days: '3.00',
              present_count: 3,
              absent_count: 0,
              half_day_count: 0,
              missing_count: 0,
              holiday_override_count: 0,
            },
          });
        case 'get_settings':
          return fulfill({
            current: {
              business_name: 'Shreeji Timber Mart',
              business_timezone: 'Asia/Kolkata',
              rounding_mode: 'half_up',
              half_day_factor: 0.5,
              advance_cap_pct: 100.0,
              attendance_backfill_days: 31,
              holiday_work_daily_paid: true,
              holiday_work_monthly_extra: false,
              use_departments: false,
              mfa_required_for_privileged: true,
              settings_version: 2,
              reason: 'Verified config',
              created_at: '2026-12-02T07:45:37Z',
            },
            history: [],
          });
        default:
          return fulfill({});
      }
    });

    // 0. Sign in via standard LoginPage with no developer bypass button present
    await page.goto('/login');
    await expect(page.getByRole('button', { name: /Developer Login/i })).toHaveCount(0);
    await page.getByLabel('User ID').fill('USR-0001');
    await page.getByLabel('Password').fill('StrongPassword123!');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText('Active Employees')).toBeVisible();

    // 1. Attendance submission -> Employee Profile Attendance Tab
    await page.goto('/attendance/daily');
    await expect(page.getByText('Rakesh Thakor')).toBeVisible();
    await page.getByRole('button', { name: 'Mark all Present' }).click();
    await page.getByRole('button', { name: /^Save\s*\(/i }).click();
    await expect.poll(() => attendanceSavedToday).toBe(true);

    await page.goto('/employees/e1');
    await expect(page.getByText('Karamsad')).toBeVisible();
    await page.getByRole('tab', { name: /Attendance/i }).click();
    await expect(page.getByText('P · Present')).toBeVisible();

    // 2. Payroll detail: blocking details -> hidden inline preflight (popup + alert) -> Edit Dates -> Mark Reviewed -> Finalize Payroll
    await page.goto('/payroll/p1');
    await expect(page.getByText('24 unmarked scheduled day(s)').first()).toBeVisible();
    await expect(page.getByText('Step 1: Pre-flight Checklist (E-18)')).toHaveCount(0);
    await expect(
      page.getByText('Rakesh Thakor (EMP-0001) missing attendance on 2026-12-06'),
    ).toHaveCount(0);
    await expect(page.getByText(/Pre-flight alert: 1 blocking, 0 warnings/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Pre-flight Details/i })).toHaveCount(0);
    await page.getByRole('button', { name: /Edit Dates/i }).click();
    await page.getByRole('button', { name: /Save/i }).click();
    await expect(page.getByRole('button', { name: /Mark Reviewed/i })).toBeEnabled();
    await page.getByRole('button', { name: /Mark Reviewed/i }).click();
    await expect(page.getByRole('button', { name: /Finalize Payroll/i })).toBeEnabled();
    await page.getByRole('button', { name: /Finalize Payroll/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Finalize & Lock Payroll' }).click();
    await expect(page.getByText('Finalized').first()).toBeVisible();

    // 3. Advance reversal dialog
    await page.goto('/advances/adv1');
    await expect(page.getByText('ADV-2026-00001')).toBeVisible();
    await page.getByRole('button', { name: /Reverse Advance/i }).click();
    await page.getByLabel(/Reversal reason/i).fill('Duplicate voucher');
    await page.getByRole('button', { name: /Confirm Reversal/i }).click();
    await expect(page.getByText(/reversed/i).first()).toBeVisible();

    // 4. Smoke-verify fixed screens across website
    await page.goto('/');
    await expect(page.getByText('Active Employees')).toBeVisible();

    await page.goto('/attendance/summary');
    await page.getByRole('tab', { name: /Week/i }).click();
    await page.getByRole('tab', { name: /Quarter/i }).click();

    await page.goto('/calendar');
    await expect(page.getByRole('button', { name: /Weekly Off Rule/i })).toBeVisible();

    await page.goto('/reports');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Rakesh Thakor')).toBeVisible();
    await expect(page.getByText('e1-hidden')).toHaveCount(0);
    await expect(page.getByRole('columnheader')).toHaveText([
      'Category',
      'Employee Code',
      'Full Name',
      'Payable Days',
      'Present Days',
      'Absent Days',
      'Half Days',
      'Missing Day Count',
      'Holiday Adjustments',
    ]);

    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByLabel(/Business Name/i)).toHaveValue('Shreeji Timber Mart');

    // 5. Mobile viewport (375x812) slide-over drawer, card rendering, and zero horizontal overflow
    const assertFitsMobileViewport = async () => {
      const fits = await page.evaluate(() => {
        const g = globalThis as unknown as {
          innerWidth: number;
          document: { documentElement: { scrollWidth: number } };
        };
        return g.document.documentElement.scrollWidth <= g.innerWidth;
      });
      expect(fits).toBe(true);
    };

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await assertFitsMobileViewport();

    await page.getByRole('button', { name: 'More navigation' }).click();
    const mobDrawer = page.getByRole('dialog', { name: 'Shreeji EMS' });
    await expect(mobDrawer).toBeVisible();
    await mobDrawer.getByRole('link', { name: /Advances/i }).click();
    await expect(page.getByRole('heading', { name: 'Advances' })).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByText('ADV-2026-00001')).toBeVisible();
    await assertFitsMobileViewport();

    await page.goto('/attendance/daily');
    await expect(page.getByRole('heading', { name: 'Daily Attendance' })).toBeVisible();
    await assertFitsMobileViewport();
  });
});
