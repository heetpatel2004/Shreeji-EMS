-- Sync profiles.last_login_at with auth.users.last_sign_in_at, expose the latest login
-- timestamp in api.list_users / api.me, and add api.record_login() for client login logging.

CREATE OR REPLACE FUNCTION api.list_users()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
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
        'email', p.email,
        'display_name', p.display_name,
        'role_id', r.id,
        'role_name', r.name,
        'role_display_name', r.display_name,
        'is_active', p.is_active,
        'mfa_required', p.mfa_required,
        'mfa_enrolled', EXISTS (
          SELECT 1 FROM auth.mfa_factors f
          WHERE f.user_id = p.id AND f.status = 'verified'
        ),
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
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid;
  v_profile record;
  v_perms text[];
  v_mfa_enrolled boolean;
  v_mfa_enforcement boolean;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required' USING ERRCODE = 'P0001';
  END IF;

  SELECT
    p.id,
    p.email,
    p.display_name,
    p.is_active,
    p.mfa_required,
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

  SELECT EXISTS (
    SELECT 1
    FROM auth.mfa_factors f
    WHERE f.user_id = v_uid
      AND f.status = 'verified'
  ) INTO v_mfa_enrolled;

  v_mfa_enforcement := v_profile.mfa_required OR (
    v_perms && ARRAY['payroll.approve', 'users.manage', 'audit.view', 'export.run']
  );

  RETURN jsonb_build_object(
    'id', v_profile.id,
    'email', v_profile.email,
    'display_name', v_profile.display_name,
    'is_active', v_profile.is_active,
    'role_id', v_profile.role_id,
    'role_name', v_profile.role_name,
    'role_display_name', v_profile.role_display_name,
    'permissions', to_jsonb(v_perms),
    'mfa_required', v_mfa_enforcement,
    'mfa_enrolled', v_mfa_enrolled,
    'aal', COALESCE(auth.jwt() ->> 'aal', 'aal1'),
    'last_login_at', v_profile.last_login_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION api.record_login()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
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
    jsonb_build_object('email', v_profile.email)
  );
END;
$function$;

REVOKE ALL ON FUNCTION api.record_login() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.record_login() TO authenticated;

-- Backfill existing profiles.last_login_at from auth.users.last_sign_in_at
UPDATE app.profiles p
SET last_login_at = au.last_sign_in_at
FROM auth.users au
WHERE au.id = p.id
  AND au.last_sign_in_at IS NOT NULL
  AND (p.last_login_at IS NULL OR au.last_sign_in_at > p.last_login_at);
