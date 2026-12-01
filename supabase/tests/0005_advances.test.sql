BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(7);

INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, aud, role, created_at, updated_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'owner@test.local', 'hash', now(), 'authenticated', 'authenticated', now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'hr@test.local', 'hash', now(), 'authenticated', 'authenticated', now(), now());

INSERT INTO app.profiles (id, email, display_name, role_id, is_active)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', 'Owner', (SELECT id FROM app.roles WHERE name = 'owner'), true),
  ('22222222-2222-2222-2222-222222222222', 'hr@test.local', 'HR Op', (SELECT id FROM app.roles WHERE name = 'hr_operator'), true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}', true);

SELECT api.create_employee('{"full_name":"Kiran Verma","joining_date":"2026-10-01","category":"monthly","rate":"20000"}'::jsonb);

-- Request two advances (oldest 3000, newer 2000)
SELECT api.request_advance((SELECT id FROM app.employees WHERE full_name = 'Kiran Verma'), 3000, '2026-10-10', 'cash', 'First');
SELECT api.request_advance((SELECT id FROM app.employees WHERE full_name = 'Kiran Verma'), 2000, '2026-10-20', 'upi', 'Second');

-- Requested advance creates ZERO recoverable balance (F5)
SELECT is(private.employee_outstanding_advance((SELECT id FROM app.employees WHERE full_name = 'Kiran Verma')), 0.00::numeric(14,2), 'Unconfirmed advance has 0 outstanding');

-- HR operator cannot approve advance
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal1"}', true);
SELECT throws_ok(
  $$SELECT api.approve_advance((SELECT id FROM app.advances WHERE notes = 'First'), true, 'ok', 1)$$,
  'P0001',
  'UNAUTHORIZED: Missing advances.approve permission',
  'hr_operator cannot approve advances'
);

-- Owner approves & disburses both
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}', true);
SELECT api.approve_advance((SELECT id FROM app.advances WHERE notes = 'First'), true, 'Approved', 1);
SELECT api.confirm_disbursement((SELECT id FROM app.advances WHERE notes = 'First'), '2026-10-11', 'cash', 'CASH-1', 2);

SELECT api.approve_advance((SELECT id FROM app.advances WHERE notes = 'Second'), true, 'Approved', 1);
SELECT api.confirm_disbursement((SELECT id FROM app.advances WHERE notes = 'Second'), '2026-10-21', 'upi', 'UPI-2', 2);

SELECT is(private.employee_outstanding_advance((SELECT id FROM app.employees WHERE full_name = 'Kiran Verma')), 5000.00::numeric(14,2), 'Disbursed advances total 5000');

-- FIFO allocation of 4000 allocates 3000 to First and 1000 to Second
SELECT is(
  (SELECT allocated FROM private.allocate_recovery((SELECT id FROM app.employees WHERE full_name = 'Kiran Verma'), 4000.00) ORDER BY reference LIMIT 1),
  3000.00::numeric(14,2),
  'FIFO allocates oldest advance completely first'
);
SELECT is(
  (SELECT SUM(allocated) FROM private.allocate_recovery((SELECT id FROM app.employees WHERE full_name = 'Kiran Verma'), 4000.00))::numeric(14,2),
  4000.00::numeric(14,2),
  'FIFO split sums to requested 4000'
);

-- Duplicate posted recovery prevented by unique index
INSERT INTO app.advance_recoveries (advance_id, payroll_item_id, revision_no, amount, status)
VALUES ((SELECT id FROM app.advances WHERE notes = 'First'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 1000.00, 'posted');

SELECT throws_ok(
  $$INSERT INTO app.advance_recoveries (advance_id, payroll_item_id, revision_no, amount, status)
    VALUES ((SELECT id FROM app.advances WHERE notes = 'First'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 500.00, 'posted')$$,
  '23505',
  NULL,
  'Duplicate posted recovery prevented by unique index'
);

-- Reversal blocked when posted recoveries exist
SELECT throws_ok(
  $$SELECT api.reverse_advance((SELECT id FROM app.advances WHERE notes = 'First'), 'Mistake', 3)$$,
  'P0001',
  'RECOVERIES_EXIST: Reverse linked payroll recoveries before reversing advance',
  'Cannot reverse advance with active posted recoveries'
);

SELECT * FROM finish();
ROLLBACK;
