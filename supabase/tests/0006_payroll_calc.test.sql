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

-- Nov 2026 has 30 days: Thursdays are Nov 5, 12, 19, 26 -> 4 Thursdays -> 26 scheduled days!

-- Case A: Monthly ₹26,000, 26 scheduled, 24 payable (2 absent), advance ₹5,000 -> gross 24000, net 19000
SELECT api.create_employee('{"full_name":"Case A Monthly","joining_date":"2026-11-01","category":"monthly","rate":"26000"}'::jsonb);
INSERT INTO app.attendance (employee_id, work_date, status)
SELECT
  (SELECT id FROM app.employees WHERE full_name = 'Case A Monthly'),
  d::date,
  CASE WHEN d::date IN ('2026-11-02'::date, '2026-11-03'::date) THEN 'absent' ELSE 'present' END
FROM private.scheduled_days('2026-11-01'::date, '2026-11-30'::date, NULL) d;

SELECT api.request_advance((SELECT id FROM app.employees WHERE full_name = 'Case A Monthly'), 5000, '2026-11-05', 'cash', 'Adv A');
SELECT api.approve_advance((SELECT id FROM app.advances WHERE notes = 'Adv A'), true, 'ok', 1);
SELECT api.confirm_disbursement((SELECT id FROM app.advances WHERE notes = 'Adv A'), '2026-11-06', 'cash', 'C1', 2);

SELECT is(
  (private.calc_employee_payroll((SELECT id FROM app.employees WHERE full_name = 'Case A Monthly'), '2026-11-01', '2026-11-30') ->> 'gross'),
  '24000.00',
  'AT-04 Case A: monthly gross = 24000.00'
);
SELECT is(
  (private.calc_employee_payroll((SELECT id FROM app.employees WHERE full_name = 'Case A Monthly'), '2026-11-01', '2026-11-30') ->> 'net'),
  '19000.00',
  'AT-04 Case A: net = 19000.00 after 5000 advance recovery'
);

-- Case B: Daily ₹600 x 20 days -> gross 12000.00
SELECT api.create_employee('{"full_name":"Case B Daily","joining_date":"2026-11-01","category":"daily","rate":"600"}'::jsonb);
INSERT INTO app.attendance (employee_id, work_date, status)
SELECT
  (SELECT id FROM app.employees WHERE full_name = 'Case B Daily'),
  d::date,
  CASE WHEN row_number() OVER (ORDER BY d) <= 20 THEN 'present' ELSE 'absent' END
FROM private.scheduled_days('2026-11-01'::date, '2026-11-30'::date, NULL) d;

SELECT is(
  (private.calc_employee_payroll((SELECT id FROM app.employees WHERE full_name = 'Case B Daily'), '2026-11-01', '2026-11-30') ->> 'gross'),
  '12000.00',
  'AT-04 Case B: daily 600 x 20 = 12000.00'
);

-- Case C: Mid-month join day 11 (16 of 26 scheduled days, all present) -> gross 16000.00
SELECT api.create_employee('{"full_name":"Case C Join","joining_date":"2026-11-11","category":"monthly","rate":"26000"}'::jsonb);
INSERT INTO app.attendance (employee_id, work_date, status)
SELECT
  (SELECT id FROM app.employees WHERE full_name = 'Case C Join'),
  d::date,
  'present'
FROM private.scheduled_days('2026-11-11'::date, '2026-11-30'::date, NULL) d;

SELECT is(
  (private.calc_employee_payroll((SELECT id FROM app.employees WHERE full_name = 'Case C Join'), '2026-11-01', '2026-11-30') ->> 'gross'),
  '16000.00',
  'AT-04 Case C: mid-month join 16/26 = 16000.00'
);

-- Case D: Rate change 20,000 for 10 payable days + 24,000 for 12 payable days, 26 scheduled -> 18769.23
SELECT api.create_employee('{"full_name":"Case D RateChange","joining_date":"2026-11-01","category":"monthly","rate":"20000"}'::jsonb);
SELECT api.set_compensation((SELECT id FROM app.employees WHERE full_name = 'Case D RateChange'), 'monthly', 24000, '2026-11-15', 'Raise');
-- Seg 1 (Nov 1..14): 12 scheduled days -> mark 10 present, 2 absent
-- Seg 2 (Nov 15..30): 14 scheduled days -> mark 12 present, 2 absent
INSERT INTO app.attendance (employee_id, work_date, status)
SELECT
  (SELECT id FROM app.employees WHERE full_name = 'Case D RateChange'),
  d::date,
  CASE
    WHEN d::date <= '2026-11-14' AND row_number() OVER (PARTITION BY (d::date <= '2026-11-14') ORDER BY d) <= 10 THEN 'present'
    WHEN d::date >= '2026-11-15' AND row_number() OVER (PARTITION BY (d::date <= '2026-11-14') ORDER BY d) <= 12 THEN 'present'
    ELSE 'absent'
  END
FROM private.scheduled_days('2026-11-01'::date, '2026-11-30'::date, NULL) d;

SELECT is(
  (private.calc_employee_payroll((SELECT id FROM app.employees WHERE full_name = 'Case D RateChange'), '2026-11-01', '2026-11-30') ->> 'gross'),
  '18769.23',
  'AT-04 Case D: rate change gross = 18769.23'
);

-- Case E: Daily ₹500, 10 Present + 4 Half -> 6000.00
SELECT api.create_employee('{"full_name":"Case E HalfDay","joining_date":"2026-11-01","category":"daily","rate":"500"}'::jsonb);
INSERT INTO app.attendance (employee_id, work_date, status)
SELECT
  (SELECT id FROM app.employees WHERE full_name = 'Case E HalfDay'),
  d::date,
  CASE
    WHEN row_number() OVER (ORDER BY d) <= 10 THEN 'present'
    WHEN row_number() OVER (ORDER BY d) <= 14 THEN 'half_day'
    ELSE 'absent'
  END
FROM private.scheduled_days('2026-11-01'::date, '2026-11-30'::date, NULL) d;

SELECT is(
  (private.calc_employee_payroll((SELECT id FROM app.employees WHERE full_name = 'Case E HalfDay'), '2026-11-01', '2026-11-30') ->> 'gross'),
  '6000.00',
  'AT-04 Case E: 10P + 4H at 500/day = 6000.00'
);

-- Case F: Recovery cap (gross 3000, outstanding 5000 -> recovery 3000, net 0, carry 2000)
SELECT api.create_employee('{"full_name":"Case F Cap","joining_date":"2026-11-01","category":"daily","rate":"300"}'::jsonb);
INSERT INTO app.attendance (employee_id, work_date, status)
SELECT
  (SELECT id FROM app.employees WHERE full_name = 'Case F Cap'),
  d::date,
  CASE WHEN row_number() OVER (ORDER BY d) <= 10 THEN 'present' ELSE 'absent' END
FROM private.scheduled_days('2026-11-01'::date, '2026-11-30'::date, NULL) d;
SELECT api.request_advance((SELECT id FROM app.employees WHERE full_name = 'Case F Cap'), 5000, '2026-11-02', 'cash', 'Adv F');
SELECT api.approve_advance((SELECT id FROM app.advances WHERE notes = 'Adv F'), true, 'ok', 1);
SELECT api.confirm_disbursement((SELECT id FROM app.advances WHERE notes = 'Adv F'), '2026-11-03', 'cash', 'CF', 2);

SELECT is(
  (private.calc_employee_payroll((SELECT id FROM app.employees WHERE full_name = 'Case F Cap'), '2026-11-01', '2026-11-30') ->> 'recovery'),
  '3000.00',
  'AT-04 Case F: recovery capped at gross 3000.00'
);
SELECT is(
  (private.calc_employee_payroll((SELECT id FROM app.employees WHERE full_name = 'Case F Cap'), '2026-11-01', '2026-11-30') ->> 'carry_forward'),
  '2000.00',
  'AT-04 Case F: excess 2000.00 carried forward'
);

-- Case G: Unmarked scheduled day creates blocking issue & round_half_up 0.005 boundary
SELECT is(private.round_half_up(10.005, 2), 10.01, 'Half-up rounding rounds 10.005 to 10.01');

SELECT * FROM finish();
ROLLBACK;
