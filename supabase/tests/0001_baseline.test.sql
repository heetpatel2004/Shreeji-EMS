BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(9);

-- Schemas exist
SELECT has_schema('app', 'Schema app exists');
SELECT has_schema('api', 'Schema api exists');
SELECT has_schema('private', 'Schema private exists');

-- Required extensions exist
SELECT has_extension('pgcrypto', 'Extension pgcrypto enabled');
SELECT has_extension('btree_gist', 'Extension btree_gist enabled');
SELECT has_extension('pg_trgm', 'Extension pg_trgm enabled');

-- anon & authenticated have no USAGE on app or private
SELECT ok(
  NOT has_schema_privilege('anon', 'app', 'USAGE'),
  'anon cannot access schema app'
);
SELECT ok(
  NOT has_schema_privilege('authenticated', 'app', 'USAGE'),
  'authenticated has no direct USAGE on schema app'
);
SELECT ok(
  NOT has_schema_privilege('anon', 'private', 'USAGE'),
  'anon cannot access schema private'
);

SELECT * FROM finish();

ROLLBACK;
