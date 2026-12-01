# UAT & Go-Live Pack (AT-01…AT-08, P7.3)

## Scripted UAT Scenarios (Staging / Sanitized Data)

1. **AT-01 Access Boundaries:** Operator without `salary.view` logs in; verify rates/payroll amounts are hidden in UI and returned `null` from RPCs; deactivate operator and verify immediate session termination.
2. **AT-02 Concurrency:** Two devices open `/attendance/daily`; Device A saves; Device B attempts stale save and receives explicit `CONFLICT` banner without silent overwrite.
3. **AT-03 Thursday / Holiday Override:** Mark employee Present on Thursday; cancel dialog (verify 0 rows saved); re-save with reason + permission (verify saved + audited).
4. **AT-04 Calculation Golden Cases:** Verify `supabase/tests/fixtures/payroll_cases.csv` against `private.calc_employee_payroll`.
5. **AT-05 Advance FIFO & Double Finalize:** Request → Approve → Disburse two advances; finalize payroll twice; verify single FIFO recovery posting.
6. **AT-06 Finalized Immutability & Payments:** Attempt attendance/rate edit inside finalized period (`PERIOD_LOCKED`); record partial payment, block overpayment, reverse payment, verify balance reconciles.
7. **AT-07 Dashboard & Audit Reconciliation:** Verify Dashboard KPI equals Reports Hub total; inspect Audit Explorer diff drawer.
8. **AT-08 Go-Live Gate:** HTTPS active, production secrets stored only in Vercel/Supabase/GitHub, MFA enrolled for Owner/Approver, backups verified, Owner sign-off on D-01…D-14.
