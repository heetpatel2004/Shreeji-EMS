-- Simplify Authentication & Authorization per Owner decision (updates AUTH-01, AUTH-03, TRD §4.1):
-- 1. Add admin-generated User ID (`login_id`) to `app.profiles` so credentials require no email.
-- 2. Remove mandatory TOTP MFA (`AAL2`) enforcement across RPCs, RLS policies, and profiles while
--    preserving server-side RBAC, self-escalation prevention, and append-only auditing.

-- ============================================================================
-- 1. Disable mandatory TOTP MFA (AAL2) enforcement
-- ============================================================================

CREATE OR REPLACE FUNCTION private.require_aal2()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT true;
$$;

DROP POLICY IF EXISTS audit_events_select_authorized ON app.audit_events;
CREATE POLICY audit_events_select_authorized ON app.audit_events
  FOR SELECT TO authenticated
  USING (private.has_perm('audit.view'));

UPDATE app.profiles
SET mfa_required = false
WHERE mfa_required = true;

ALTER TABLE app.profiles
  ALTER COLUMN mfa_required SET DEFAULT false;

ALTER TABLE app.app_settings
  ALTER COLUMN mfa_required_for_privileged SET DEFAULT false;

INSERT INTO app.app_settings (
  settings_version,
  business_name,
  business_timezone,
  rounding_mode,
  holiday_work_daily_paid,
  holiday_work_monthly_extra,
  half_day_factor,
  advance_cap_pct,
  attendance_backfill_days,
  mfa_required_for_privileged,
  use_departments,
  reason,
  created_by
)
SELECT
  s.settings_version + 1,
  s.business_name,
  s.business_timezone,
  s.rounding_mode,
  s.holiday_work_daily_paid,
  s.holiday_work_monthly_extra,
  s.half_day_factor,
  s.advance_cap_pct,
  s.attendance_backfill_days,
  false,
  s.use_departments,
  'Disable mandatory TOTP MFA (User ID + Password authentication)',
  NULL
FROM app.app_settings s
WHERE NOT EXISTS (
  SELECT 1 FROM app.app_settings s2 WHERE s2.settings_version = s.settings_version + 1
)
ORDER BY s.settings_version DESC
LIMIT 1;

UPDATE app.permissions
SET description = CASE key
  WHEN 'payroll.approve' THEN 'Finalize and reopen payroll periods'
  WHEN 'export.run' THEN 'Export CSV, XLSX, and PDF reports'
  WHEN 'audit.view' THEN 'View audit trail and field-level diffs'
  WHEN 'users.manage' THEN 'Create user credentials, reset passwords, manage roles, permissions, and account status'
  ELSE description
END
WHERE key IN ('payroll.approve', 'export.run', 'audit.view', 'users.manage');

-- ============================================================================
-- 2. Add `login_id` to `app.profiles` and backfill existing users
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS app.user_login_id_seq START 1;
REVOKE ALL ON SEQUENCE app.user_login_id_seq FROM PUBLIC, anon, authenticated;

ALTER TABLE app.profiles
  ADD COLUMN IF NOT EXISTS login_id text;

DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT id
    FROM app.profiles
    WHERE login_id IS NULL OR btrim(login_id) = ''
    ORDER BY created_at ASC, id ASC
  LOOP
    UPDATE app.profiles
    SET login_id = 'USR-' || lpad(nextval('app.user_login_id_seq')::text, 4, '0')
    WHERE id = v_rec.id;
  END LOOP;
END $$;

ALTER TABLE app.profiles
  ALTER COLUMN login_id SET DEFAULT ('USR-' || lpad(nextval('app.user_login_id_seq')::text, 4, '0')),
  ALTER COLUMN login_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_login_id_ci
  ON app.profiles (lower(login_id));

-- ============================================================================
-- 3. Update `api.list_users`, `api.me`, `api.record_login`, and `api.next_user_login_id`
-- ============================================================================

CREATE OR REPLACE FUNCTION api.list_users()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT private.has_perm('users.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing users.manage permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'login_id', p.login_id,
        'email', p.email,
        'display_name', p.display_name,
        'role_id', r.id,
        'role_name', r.name,
        'role_display_name', r.display_name,
        'is_active', p.is_active,
        'mfa_required', false,
        'mfa_enrolled', false,
        'last_login_at', COALESCE(
          GREATEST(p.last_login_at, au.last_sign_in_at),
          p.last_login_at,
          au.last_sign_in_at
        ),
        'row_version', p.row_version,
        'extra_permissions', COALESCE(
          (SELECT jsonb_agg(up.permission_key ORDER BY up.permission_key)
           FROM app.user_permissions up
           WHERE up.user_id = p.id),
          '[]'::jsonb
        )
      )
      ORDER BY p.display_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM app.profiles p
  JOIN app.roles r ON r.id = p.role_id
  LEFT JOIN auth.users au ON au.id = p.id;

  RETURN v_rows;
END;
$function$;

CREATE OR REPLACE FUNCTION api.me()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid;
  v_profile record;
  v_perms text[];
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required' USING ERRCODE = 'P0001';
  END IF;

  SELECT
    p.id,
    p.login_id,
    p.email,
    p.display_name,
    p.is_active,
    COALESCE(
      GREATEST(p.last_login_at, au.last_sign_in_at),
      p.last_login_at,
      au.last_sign_in_at
    ) AS last_login_at,
    r.id AS role_id,
    r.name AS role_name,
    r.display_name AS role_display_name
  INTO v_profile
  FROM app.profiles p
  JOIN app.roles r ON r.id = p.role_id
  LEFT JOIN auth.users au ON au.id = p.id
  WHERE p.id = v_uid;

  IF NOT FOUND OR v_profile.is_active = false THEN
    RAISE EXCEPTION 'ACCOUNT_INACTIVE: User account is inactive or not provisioned'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT perm ORDER BY perm), ARRAY[]::text[])
  INTO v_perms
  FROM (
    SELECT rp.permission_key AS perm
    FROM app.role_permissions rp
    WHERE rp.role_id = v_profile.role_id
    UNION
    SELECT up.permission_key AS perm
    FROM app.user_permissions up
    WHERE up.user_id = v_uid
  ) combined;

  RETURN jsonb_build_object(
    'id', v_profile.id,
    'login_id', v_profile.login_id,
    'email', v_profile.email,
    'display_name', v_profile.display_name,
    'is_active', v_profile.is_active,
    'role_id', v_profile.role_id,
    'role_name', v_profile.role_name,
    'role_display_name', v_profile.role_display_name,
    'permissions', to_jsonb(v_perms),
    'mfa_required', false,
    'mfa_enrolled', false,
    'aal', COALESCE(auth.jwt() ->> 'aal', 'aal1'),
    'last_login_at', v_profile.last_login_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION api.record_login()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_profile app.profiles%ROWTYPE;
  v_auth_last timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_profile FROM app.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_profile.is_active = false THEN
    RETURN;
  END IF;

  SELECT last_sign_in_at INTO v_auth_last FROM auth.users WHERE id = v_uid;

  UPDATE app.profiles
  SET last_login_at = COALESCE(
    GREATEST(v_profile.last_login_at, v_auth_last, now()),
    now()
  )
  WHERE id = v_uid;

  INSERT INTO app.audit_events (
    actor_id, actor_name, action, entity_type, entity_id, after_data
  ) VALUES (
    v_uid,
    v_profile.display_name,
    'auth.login_success',
    'auth',
    v_uid::text,
    jsonb_build_object('login_id', v_profile.login_id, 'email', v_profile.email)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION api.next_user_login_id()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_next int;
BEGIN
  IF NOT private.has_perm('users.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing users.manage permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(max((regexp_match(p.login_id, '^USR-([0-9]+)$'))[1]::int), 0) + 1
  INTO v_next
  FROM app.profiles p;

  RETURN 'USR-' || lpad(v_next::text, 4, '0');
END;
$function$;

REVOKE ALL ON FUNCTION api.next_user_login_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.next_user_login_id() TO authenticated;

-- ============================================================================
-- 4. Update Edge-only admin & login helper RPCs (`service_role` only)
-- ============================================================================

CREATE OR REPLACE FUNCTION api.edge_validate_create_user(
  p_role_name text,
  p_login_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role app.roles%ROWTYPE;
  v_login_id text := btrim(COALESCE(p_login_id, ''));
  v_next_num int;
BEGIN
  SELECT * INTO v_role FROM app.roles WHERE name = btrim(COALESCE(p_role_name, ''));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNKNOWN_ROLE: Role does not exist' USING ERRCODE = 'P0001';
  END IF;

  IF v_login_id = '' THEN
    SELECT COALESCE(max((regexp_match(p.login_id, '^USR-([0-9]+)$'))[1]::int), 0) + 1
    INTO v_next_num
    FROM app.profiles p;
    v_login_id := 'USR-' || lpad(v_next_num::text, 4, '0');
  ELSE
    IF v_login_id !~ '^[A-Za-z0-9._-]{3,40}$' THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: User ID must be 3-40 characters (letters, numbers, ., _, -)'
        USING ERRCODE = 'P0001';
    END IF;
    IF v_login_id ~* '^usr-[0-9]+$' THEN
      v_login_id := upper(v_login_id);
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM app.profiles p WHERE lower(p.login_id) = lower(v_login_id)) THEN
    RAISE EXCEPTION 'USER_ALREADY_EXISTS: User ID "%" is already in use', v_login_id
      USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object(
    'role_id', v_role.id,
    'role_name', v_role.name,
    'login_id', v_login_id
  );
END;
$$;

DROP FUNCTION IF EXISTS api.edge_provision_user_profile(uuid, text, text, text, uuid, text, text);

CREATE OR REPLACE FUNCTION api.edge_provision_user_profile(
  p_user_id uuid,
  p_login_id text,
  p_display_name text,
  p_role_name text,
  p_actor_id uuid,
  p_actor_name text,
  p_reason text DEFAULT 'Admin created credential',
  p_email text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role app.roles%ROWTYPE;
  v_login_id text := btrim(COALESCE(p_login_id, ''));
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_name text := btrim(COALESCE(p_display_name, ''));
  v_reason text := COALESCE(NULLIF(btrim(p_reason), ''), 'Admin created credential');
  v_seq_num int;
BEGIN
  IF p_user_id IS NULL OR v_login_id = '' OR v_name = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: user_id, login_id, and display_name are required'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_role FROM app.roles WHERE name = btrim(COALESCE(p_role_name, ''));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNKNOWN_ROLE: Role does not exist' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app.profiles (
    id, login_id, email, display_name, role_id, is_active, mfa_required, created_by, updated_by
  )
  VALUES (
    p_user_id, v_login_id, v_email, v_name, v_role.id, true, false, p_actor_id, p_actor_id
  );

  v_seq_num := (regexp_match(v_login_id, '^USR-([0-9]+)$'))[1]::int;
  IF v_seq_num IS NOT NULL THEN
    PERFORM setval(
      'app.user_login_id_seq',
      GREATEST(
        v_seq_num,
        COALESCE((SELECT max((regexp_match(login_id, '^USR-([0-9]+)$'))[1]::int) FROM app.profiles), 1)
      ),
      true
    );
  END IF;

  INSERT INTO app.audit_events (
    actor_id, actor_name, action, entity_type, entity_id, after_data, reason
  )
  VALUES (
    p_actor_id,
    COALESCE(NULLIF(btrim(p_actor_name), ''), 'system'),
    'user.created',
    'profile',
    p_user_id::text,
    jsonb_build_object(
      'login_id', v_login_id,
      'display_name', v_name,
      'role_name', v_role.name
    ),
    v_reason
  );

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'login_id', v_login_id,
    'role_id', v_role.id,
    'mfa_required', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.edge_resolve_login_account(p_identifier text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ident text := btrim(COALESCE(p_identifier, ''));
  v_rec record;
BEGIN
  IF v_ident = '' THEN
    RETURN NULL;
  END IF;

  SELECT
    p.id,
    p.login_id,
    p.display_name,
    p.is_active,
    au.email AS auth_email
  INTO v_rec
  FROM app.profiles p
  JOIN auth.users au ON au.id = p.id
  WHERE lower(p.login_id) = lower(v_ident)
     OR (position('@' IN v_ident) > 0 AND lower(COALESCE(au.email, '')) = lower(v_ident))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', v_rec.id,
    'login_id', v_rec.login_id,
    'display_name', v_rec.display_name,
    'is_active', v_rec.is_active,
    'auth_email', v_rec.auth_email
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.edge_profile_summary(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', p.id,
    'login_id', p.login_id,
    'display_name', p.display_name,
    'row_version', p.row_version
  )
  FROM app.profiles p
  WHERE p.id = p_user_id;
$$;

CREATE OR REPLACE FUNCTION private.audit_profile_deleted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO app.audit_events (
    actor_id,
    actor_name,
    action,
    entity_type,
    entity_id,
    before_data,
    reason
  )
  VALUES (
    auth.uid(),
    COALESCE(
      (SELECT p.display_name FROM app.profiles p WHERE p.id = auth.uid()),
      'supabase_auth'
    ),
    'user.deleted',
    'profile',
    OLD.id::text,
    jsonb_build_object(
      'login_id', OLD.login_id,
      'email', OLD.email,
      'display_name', OLD.display_name,
      'role_id', OLD.role_id,
      'is_active', OLD.is_active
    ),
    'Auth user removed'
  );
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION api.edge_validate_create_user(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION api.edge_provision_user_profile(uuid, text, text, text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION api.edge_resolve_login_account(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION api.edge_profile_summary(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION api.edge_validate_create_user(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION api.edge_provision_user_profile(uuid, text, text, text, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION api.edge_resolve_login_account(text) TO service_role;
GRANT EXECUTE ON FUNCTION api.edge_profile_summary(uuid) TO service_role;
