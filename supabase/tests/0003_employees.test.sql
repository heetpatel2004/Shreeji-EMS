BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(8);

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

-- Create employee
SELECT ok((api.create_employee('{"full_name":"Aarav Patel","phone":"9999999999","joining_date":"2026-11-01","category":"monthly","rate":"26000"}'::jsonb) ->> 'employee_code') LIKE 'EMP-%', 'create_employee generates EMP-code');

-- Change rate keeps history
SELECT ok(
  (api.set_compensation((SELECT id FROM app.employees WHERE full_name = 'Aarav Patel'), 'daily', 900, '2026-11-15', 'Switch to daily') ->> 'effective_from') = '2026-11-15',
  'set_compensation changes category and preserves prior segment'
);
SELECT is(
  (SELECT count(*)::int FROM app.employee_compensation WHERE employee_id = (SELECT id FROM app.employees WHERE full_name = 'Aarav Patel')),
  2,
  'Two compensation segments stored'
);

-- Overlapping compensation rejected
SELECT throws_ok(
  $$SELECT api.set_compensation((SELECT id FROM app.employees WHERE full_name = 'Aarav Patel'), 'daily', 950, '2026-11-10', 'Overlap')$$,
  'P0001',
  NULL,
  'Overlapping compensation rejected'
);

-- HR without salary.view sees NULL current_rate
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal1"}', true);
SELECT is(
  ((api.employees_search('Aarav') -> 'rows' -> 0) ->> 'current_rate'),
  NULL,
  'Operator without salary.view cannot read rates'
);

-- Formula injection in CSV import dry run rejected
SELECT is(
  ((api.import_employees_dry_run('[{"full_name":"=CMD()","category":"monthly","rate":"20000","joining_date":"2026-11-01"}]'::jsonb) -> 'rows' -> 0) ->> 'valid')::boolean,
  false,
  'CSV dry run rejects formula prefix'
);

RESET ROLE;

-- Code immutable and hard delete blocked
SELECT throws_ok(
  $$UPDATE app.employees SET employee_code = 'EMP-9999' WHERE full_name = 'Aarav Patel'$$,
  'P0001',
  'CODE_IMMUTABLE: employee_code cannot be changed',
  'employee_code is immutable'
);
SELECT throws_ok(
  $$DELETE FROM app.employees WHERE full_name = 'Aarav Patel'$$,
  'P0001',
  'HARD_DELETE_FORBIDDEN: Employees cannot be hard-deleted; use deactivate',
  'Hard delete on employees is blocked'
);

SELECT * FROM finish();
ROLLBACK;
