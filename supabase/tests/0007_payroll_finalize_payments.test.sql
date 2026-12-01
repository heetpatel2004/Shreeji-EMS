BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(9);

INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, aud, role, created_at, updated_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'owner@test.local', 'hash', now(), 'authenticated', 'authenticated', now(), now());

INSERT INTO app.profiles (id, email, display_name, role_id, is_active)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', 'Owner', (SELECT id FROM app.roles WHERE name = 'owner'), true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}', true);

-- Setup employee + full attendance + advance 5000
SELECT api.create_employee('{"full_name":"Rohan Joshi","joining_date":"2026-11-01","category":"monthly","rate":"26000"}'::jsonb);
INSERT INTO app.attendance (employee_id, work_date, status)
SELECT (SELECT id FROM app.employees WHERE full_name = 'Rohan Joshi'), d::date, 'present'
FROM private.scheduled_days('2026-11-01'::date, '2026-11-30'::date, NULL) d;

SELECT api.request_advance((SELECT id FROM app.employees WHERE full_name = 'Rohan Joshi'), 5000, '2026-11-02', 'cash', 'AdvR');
SELECT api.approve_advance((SELECT id FROM app.advances WHERE notes = 'AdvR'), true, 'ok', 1);
SELECT api.confirm_disbursement((SELECT id FROM app.advances WHERE notes = 'AdvR'), '2026-11-03', 'cash', 'C-R', 2);

-- Create period & generate draft 3x (idempotent, single item, 0 posted recoveries)
SELECT api.create_payroll_period('2026-11-01'::date, '2026-11-30'::date, '2026-11');
SELECT api.generate_draft((SELECT id FROM app.payroll_periods WHERE label = '2026-11'), 'k1');
SELECT api.generate_draft((SELECT id FROM app.payroll_periods WHERE label = '2026-11'), 'k2');

SELECT is((SELECT count(*)::int FROM app.payroll_items), 1, 'Repeated generate_draft creates single item per employee');
SELECT is((SELECT count(*)::int FROM app.advance_recoveries), 0, 'Draft never posts advance recoveries');

-- Review & Finalize twice (idempotent, posts recovery once -> outstanding becomes 0)
SELECT api.mark_reviewed((SELECT id FROM app.payroll_periods WHERE label = '2026-11'));
SELECT api.finalize_payroll((SELECT id FROM app.payroll_periods WHERE label = '2026-11'), 'fin-1');
SELECT api.finalize_payroll((SELECT id FROM app.payroll_periods WHERE label = '2026-11'), 'fin-1');

SELECT is(private.employee_outstanding_advance((SELECT id FROM app.employees WHERE full_name = 'Rohan Joshi')), 0.00::numeric(14,2), 'AT-05: Advance recovered exactly once');
SELECT is((SELECT count(*)::int FROM app.advance_recoveries WHERE status = 'posted'), 1, 'AT-05: Single posted recovery row');

-- AT-06: Attendance edit blocked inside finalized period (PERIOD_LOCKED)
SELECT throws_ok(
  $$SELECT api.save_attendance('2026-11-10'::date, jsonb_build_array(jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Rohan Joshi'), 'status', 'absent', 'expected_version', 1)))$$,
  'P0001',
  NULL,
  'AT-06: Attendance locked after payroll finalization'
);

-- AT-06: Partial payment & overpayment blocked
SELECT is(
  (api.record_payment((SELECT id FROM app.payroll_items LIMIT 1), 10000, '2026-12-01', 'bank', 'UTR-1', 'pay-1') ->> 'item_status'),
  'partially_paid',
  'Partial payment updates item status to partially_paid'
);
SELECT throws_ok(
  $$SELECT api.record_payment((SELECT id FROM app.payroll_items LIMIT 1), 20000, '2026-12-01', 'bank', 'UTR-2', 'pay-2')$$,
  'P0001',
  NULL,
  'AT-06: Overpayment rejected'
);

-- Payment reversal restores balance & status
SELECT is(
  (api.reverse_payment((SELECT id FROM app.salary_payments WHERE reference = 'UTR-1'), 'Wrong UTR') ->> 'item_status'),
  'finalized',
  'AT-06: Reversing payment restores finalized unpaid balance'
);

RESET ROLE;

-- Finalized revision immutable
SELECT throws_ok(
  $$UPDATE app.payroll_item_revisions SET gross = 99999 WHERE finalized_at IS NOT NULL$$,
  'P0001',
  'FINALIZED_IMMUTABLE: Finalized payroll revision values are locked',
  'AT-06: Finalized payroll revision cannot be tampered with'
);

SELECT * FROM finish();
ROLLBACK;
