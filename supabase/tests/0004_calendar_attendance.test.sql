BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(9);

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

-- Create employee starting 2026-11-10
SELECT api.create_employee('{"full_name":"Meera Shah","joining_date":"2026-11-10","category":"daily","rate":"600"}'::jsonb);

-- 1. Thursday 2026-11-12 is weekly off -> NOT scheduled
SELECT is(private.is_scheduled_day('2026-11-12'::date, NULL), false, 'Thursday is weekly off');

-- 2. Future date rejected
SELECT throws_ok(
  format($$SELECT api.save_attendance(%L::date, jsonb_build_array(jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Meera Shah'), 'status', 'present', 'expected_version', 0)))$$, ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)::text),
  'P0001',
  NULL,
  'Future date attendance rejected'
);

-- 3. Before joining_date rejected
SELECT throws_ok(
  $$SELECT api.save_attendance('2026-11-05'::date, jsonb_build_array(jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Meera Shah'), 'status', 'present', 'expected_version', 0)))$$,
  'P0001',
  NULL,
  'Attendance before joining_date rejected'
);

-- 4. Duplicate employee in payload rejected
SELECT throws_ok(
  $$SELECT api.save_attendance('2026-11-11'::date, jsonb_build_array(
    jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Meera Shah'), 'status', 'present', 'expected_version', 0),
    jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Meera Shah'), 'status', 'absent', 'expected_version', 0)
  ))$$,
  'P0001',
  NULL,
  'Duplicate employee in bulk payload rejected'
);

-- 5. Holiday / Thursday override without confirmation rejected (AT-03)
SELECT throws_ok(
  $$SELECT api.save_attendance('2026-11-12'::date, jsonb_build_array(jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Meera Shah'), 'status', 'present', 'expected_version', 0)), false)$$,
  'P0001',
  NULL,
  'Thursday present without confirm raises HOLIDAY_CONFIRM_REQUIRED'
);
SELECT is((SELECT count(*)::int FROM app.attendance WHERE work_date = '2026-11-12'::date), 0, 'Unconfirmed holiday saves nothing');

-- 6. HR operator without override_holiday permission rejected even with confirm=true
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal1"}', true);
SELECT throws_ok(
  $$SELECT api.save_attendance('2026-11-12'::date, jsonb_build_array(jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Meera Shah'), 'status', 'present', 'expected_version', 0)), true, 'Urgent shift')$$,
  'P0001',
  'UNAUTHORIZED: Missing attendance.override_holiday permission',
  'Holiday override requires attendance.override_holiday permission'
);

-- 7. Normal save succeeds & concurrent stale expected_version raises CONFLICT (AT-02)
SELECT is(
  (api.save_attendance('2026-11-11'::date, jsonb_build_array(jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Meera Shah'), 'status', 'present', 'expected_version', 0))) ->> 'saved_count')::int,
  1,
  'Valid attendance save commits'
);
SELECT throws_ok(
  $$SELECT api.save_attendance('2026-11-11'::date, jsonb_build_array(jsonb_build_object('employee_id', (SELECT id FROM app.employees WHERE full_name = 'Meera Shah'), 'status', 'absent', 'expected_version', 0)))$$,
  'P0001',
  NULL,
  'Stale expected_version raises CONFLICT'
);

SELECT * FROM finish();
ROLLBACK;
