BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(3);

-- 1. Every table in app & private MUST have ENABLE + FORCE RLS
SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('app', 'private')
      AND c.relkind = 'r'
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
  ),
  0,
  'Every table in app and private has ENABLE + FORCE ROW LEVEL SECURITY'
);

-- 2. anon has zero INSERT/UPDATE/DELETE/SELECT privileges on app & private tables
SELECT is(
  (
    SELECT COUNT(*)::int
    FROM information_schema.role_table_grants
    WHERE table_schema IN ('app', 'private')
      AND grantee = 'anon'
  ),
  0,
  'anon has zero direct table grants on app or private'
);

-- 3. authenticated has zero INSERT/UPDATE/DELETE privileges on app & private tables
SELECT is(
  (
    SELECT COUNT(*)::int
    FROM information_schema.role_table_grants
    WHERE table_schema IN ('app', 'private')
      AND grantee = 'authenticated'
      AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
  ),
  0,
  'authenticated has zero direct DML grants on app or private tables'
);

SELECT * FROM finish();
ROLLBACK;
