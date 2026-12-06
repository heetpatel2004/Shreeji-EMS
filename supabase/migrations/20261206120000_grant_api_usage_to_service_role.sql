-- Allow Supabase Edge Functions (using service_role JWT via PostgREST) to invoke
-- the service_role-only api.edge_* helper RPCs in the `api` schema.

GRANT USAGE ON SCHEMA api TO service_role;
