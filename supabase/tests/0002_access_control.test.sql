BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(15);

-- 1. RLS enabled & forced on all Stage B tables
SELECT ok(
  (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'app' AND c.relname = 'profiles'),
  'app.profiles has ENABLE + FORCE RLS'
);
SELECT ok(
  (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'app' AND c.relname = 'audit_events'),
  'app.audit_events has ENABLE + FORCE RLS'
);
SELECT ok(
  (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'private' AND c.relname = 'idempotency'),
  'private.idempotency has ENABLE + FORCE RLS'
);

-- 2. Seeded roles & permissions exist
SELECT is((SELECT count(*)::int FROM app.roles WHERE is_system = true), 4, '4 system roles seeded');
SELECT ok((SELECT count(*)::int FROM app.permissions) >= 19, 'Permissions seeded');

-- 3. Seed synthetic auth users & profiles for matrix testing
INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, aud, role, created_at, updated_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'owner@test.local', 'hash', now(), 'authenticated', 'authenticated', now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'hr@test.local', 'hash', now(), 'authenticated', 'authenticated', now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'inactive@test.local', 'hash', now(), 'authenticated', 'authenticated', now(), now());

INSERT INTO app.profiles (id, email, display_name, role_id, is_active)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', 'Owner User', (SELECT id FROM app.roles WHERE name = 'owner'), true),
  ('22222222-2222-2222-2222-222222222222', 'hr@test.local', 'HR User', (SELECT id FROM app.roles WHERE name = 'hr_operator'), true),
  ('33333333-3333-3333-3333-333333333333', 'inactive@test.local', 'Inactive User', (SELECT id FROM app.roles WHERE name = 'owner'), false);

-- 4. Audit append-only immutability
SELECT private.write_audit('test.event', 'profile', '11111111-1111-1111-1111-111111111111', NULL, '{"secret":"abc"}'::jsonb, 'unit test');
SELECT is(
  (SELECT after_data ->> 'secret' FROM app.audit_events WHERE action = 'test.event' LIMIT 1),
  '[REDACTED]',
  'Sensitive keys are redacted in audit_events'
);
SELECT throws_ok(
  $$UPDATE app.audit_events SET reason = 'tamper' WHERE action = 'test.event'$$,
  'P0001',
  'AUDIT_IMMUTABLE: audit_events is append-only',
  'audit_events rejects UPDATE'
);
SELECT throws_ok(
  $$DELETE FROM app.audit_events WHERE action = 'test.event'$$,
  'P0001',
  'AUDIT_IMMUTABLE: audit_events is append-only',
  'audit_events rejects DELETE'
);

-- 5. Anon denied everywhere
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM app.profiles$$, '42501', NULL, 'anon cannot read app.profiles');
SELECT throws_ok($$SELECT api.me()$$, '42501', NULL, 'anon cannot execute api.me()');
RESET ROLE;

-- 6. Inactive user denied everywhere (AT-01)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal2"}', true);
SELECT throws_ok($$SELECT api.me()$$, 'P0001', 'ACCOUNT_INACTIVE: User account is inactive or not provisioned', 'inactive user denied api.me()');
SELECT is(private.has_perm('employees.read'), false, 'inactive user has no permissions');

-- 7. HR operator denied users.manage & self-escalation rejected
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal2"}', true);
SELECT throws_ok(
  $$SELECT api.set_user_role('22222222-2222-2222-2222-222222222222', 'owner', 'self promote', 1)$$,
  'P0001',
  'UNAUTHORIZED: Missing users.manage permission',
  'hr_operator cannot call set_user_role'
);

-- 8. Owner self-escalation rejected & last-owner protected
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}', true);
SELECT throws_ok(
  $$SELECT api.set_user_role('11111111-1111-1111-1111-111111111111', 'hr_operator', 'self demote', 1)$$,
  'P0001',
  'SELF_ESCALATION_FORBIDDEN: Cannot change your own role',
  'owner cannot change own role'
);
RESET ROLE;

-- Last-owner protection even from admin context when deactivating sole active owner
SELECT throws_ok(
  $$UPDATE app.profiles SET is_active = false WHERE id = '11111111-1111-1111-1111-111111111111'$$,
  'P0001',
  'LAST_OWNER_REQUIRED: At least one active Owner must remain',
  'cannot deactivate last active owner'
);

SELECT * FROM finish();

ROLLBACK;
