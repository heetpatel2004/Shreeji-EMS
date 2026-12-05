-- Forward-only migration: service_role-only helper RPCs in `api` schema so Edge Functions
-- never touch unexposed `app` or `private` schemas via PostgREST.

CREATE OR REPLACE FUNCTION api.edge_check_rate_limit(
  p_bucket_key text,
  p_limit int
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_window_start timestamptz := date_trunc('hour', now());
  v_count int;
BEGIN
  IF p_bucket_key IS NULL OR btrim(p_bucket_key) = '' OR p_limit IS NULL OR p_limit < 1 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid rate limit parameters' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO private.rate_limits (bucket_key, window_start, hit_count)
  VALUES (p_bucket_key, v_window_start, 1)
  ON CONFLICT (bucket_key, window_start)
  DO UPDATE SET hit_count = private.rate_limits.hit_count + 1
  RETURNING hit_count INTO v_count;

  RETURN v_count <= p_limit;
END;
$$;

CREATE OR REPLACE FUNCTION api.edge_validate_invite(
  p_role_name text,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role app.roles%ROWTYPE;
  v_mfa_required boolean;
  v_email text := lower(btrim(COALESCE(p_email, '')));
BEGIN
  SELECT * INTO v_role FROM app.roles WHERE name = btrim(COALESCE(p_role_name, ''));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNKNOWN_ROLE: Role does not exist' USING ERRCODE = 'P0001';
  END IF;

  IF v_email = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Email is required' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM app.profiles p WHERE lower(p.email) = v_email) THEN
    RAISE EXCEPTION 'USER_ALREADY_EXISTS: A user profile with this email already exists'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM app.role_permissions rp
    WHERE rp.role_id = v_role.id
      AND rp.permission_key IN ('payroll.approve', 'users.manage', 'audit.view', 'export.run')
  )
  INTO v_mfa_required;

  RETURN jsonb_build_object(
    'role_id', v_role.id,
    'role_name', v_role.name,
    'mfa_required', v_mfa_required
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.edge_provision_user_profile(
  p_user_id uuid,
  p_email text,
  p_display_name text,
  p_role_name text,
  p_actor_id uuid,
  p_actor_name text,
  p_reason text DEFAULT 'Admin invite'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role app.roles%ROWTYPE;
  v_mfa_required boolean;
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_name text := btrim(COALESCE(p_display_name, ''));
  v_reason text := COALESCE(NULLIF(btrim(p_reason), ''), 'Admin invite');
BEGIN
  IF p_user_id IS NULL OR v_email = '' OR v_name = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: user_id, email, and display_name are required'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_role FROM app.roles WHERE name = btrim(COALESCE(p_role_name, ''));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNKNOWN_ROLE: Role does not exist' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM app.role_permissions rp
    WHERE rp.role_id = v_role.id
      AND rp.permission_key IN ('payroll.approve', 'users.manage', 'audit.view', 'export.run')
  )
  INTO v_mfa_required;

  INSERT INTO app.profiles (
    id, email, display_name, role_id, is_active, mfa_required, created_by, updated_by
  )
  VALUES (
    p_user_id, v_email, v_name, v_role.id, true, v_mfa_required, p_actor_id, p_actor_id
  );

  INSERT INTO app.audit_events (
    actor_id, actor_name, action, entity_type, entity_id, after_data, reason
  )
  VALUES (
    p_actor_id,
    COALESCE(NULLIF(btrim(p_actor_name), ''), 'system'),
    'user.invited',
    'profile',
    p_user_id::text,
    jsonb_build_object(
      'email', v_email,
      'display_name', v_name,
      'role_name', v_role.name,
      'mfa_required', v_mfa_required
    ),
    v_reason
  );

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'role_id', v_role.id,
    'mfa_required', v_mfa_required
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.edge_profile_row_version(p_user_id uuid)
RETURNS int
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT row_version FROM app.profiles WHERE id = p_user_id;
$$;

CREATE OR REPLACE FUNCTION api.edge_unconfirmed_auth_user_id(p_email text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id
  FROM auth.users u
  WHERE lower(u.email) = lower(btrim(COALESCE(p_email, '')))
    AND u.email_confirmed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM app.profiles p WHERE p.id = u.id)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION api.edge_record_audit_event(
  p_actor_id uuid,
  p_actor_name text,
  p_action text,
  p_entity_type text,
  p_entity_id text DEFAULT NULL,
  p_after_data jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_ip text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_action = 'auth.login_success' AND p_actor_id IS NOT NULL THEN
    UPDATE app.profiles
    SET last_login_at = now()
    WHERE id = p_actor_id;
  END IF;

  INSERT INTO app.audit_events (
    actor_id, actor_name, action, entity_type, entity_id, after_data, reason, ip
  )
  VALUES (
    p_actor_id,
    COALESCE(NULLIF(btrim(p_actor_name), ''), 'system'),
    p_action,
    p_entity_type,
    p_entity_id,
    p_after_data,
    p_reason,
    p_ip
  );
END;
$$;

REVOKE ALL ON FUNCTION api.edge_check_rate_limit(text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION api.edge_validate_invite(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION api.edge_provision_user_profile(uuid, text, text, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION api.edge_profile_row_version(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION api.edge_unconfirmed_auth_user_id(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION api.edge_record_audit_event(uuid, text, text, text, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION api.edge_check_rate_limit(text, int) TO service_role;
GRANT EXECUTE ON FUNCTION api.edge_validate_invite(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION api.edge_provision_user_profile(uuid, text, text, text, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION api.edge_profile_row_version(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION api.edge_unconfirmed_auth_user_id(text) TO service_role;
GRANT EXECUTE ON FUNCTION api.edge_record_audit_event(uuid, text, text, text, text, jsonb, text, text) TO service_role;
