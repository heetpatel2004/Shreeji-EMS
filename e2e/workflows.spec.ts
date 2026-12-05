import { expect, test } from '@playwright/test';

test.describe('Full Website Interactive Workflows (DEV Bypass + Mocked RPCs)', () => {
  test('attendance submission shows in Employee Profile, payroll reviews/finalizes after date edit, and advance reversal dialog works', async ({
    page,
  }) => {
    let attendanceSavedToday = false;
    let periodEnd = '2099-12-31';
    let periodStatus: 'draft' | 'reviewed' | 'finalized' = 'draft';
    let periodVersion = 1;
    let advanceReversed = false;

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
                      message: '24 unmarked scheduled day(s)',
                      link: '/attendance/daily?date=2026-12-05',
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
            generated_at_ist: '2026-12-04 12:00:00',
            rows: [],
            totals: {},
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

    // 0. Developer Login bypass on /login
    await page.goto('/login');
    await page.getByRole('button', { name: 'Developer Login (Dev Only)' }).click();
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

    // 2. Payroll detail: blocking details -> Edit Dates -> Mark Reviewed -> Finalize Payroll
    await page.goto('/payroll/p1');
    await expect(page.getByText('24 unmarked scheduled day(s)').first()).toBeVisible();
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

    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByLabel(/Business Name/i)).toHaveValue('Shreeji Timber Mart');
  });
});
