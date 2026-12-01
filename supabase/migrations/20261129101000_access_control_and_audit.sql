-- P1.1 Access-control schema, audit foundation, RLS helpers, and identity RPCs
-- Requirements: AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUD-01, AUD-02

-- ============================================================================
-- 1. Shared audit stamp & immutability triggers
-- ============================================================================

CREATE OR REPLACE FUNCTION private.touch_audit_stamps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.created_by := COALESCE(NEW.created_by, auth.uid());
    NEW.updated_at := COALESCE(NEW.updated_at, now());
    NEW.updated_by := COALESCE(NEW.updated_by, auth.uid());
    NEW.row_version := COALESCE(NEW.row_version, 1);
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.updated_at := now();
    NEW.updated_by := auth.uid();
    NEW.row_version := OLD.row_version + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.prevent_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_IMMUTABLE: audit_events is append-only'
    USING ERRCODE = 'P0001';
END;
$$;

-- ============================================================================
-- 2. Tables: roles, permissions, role_permissions, profiles, user_permissions,
--            audit_events, private.idempotency, private.rate_limits
-- ============================================================================

CREATE TABLE app.roles (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  name text NOT NULL UNIQUE,
  display_name text NOT NULL,
  description text NOT NULL DEFAULT '',
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1
);

CREATE TRIGGER trg_roles_audit_stamps
  BEFORE INSERT OR UPDATE ON app.roles
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.permissions (
  key text PRIMARY KEY,
  module text NOT NULL,
  description text NOT NULL
);

CREATE TABLE app.role_permissions (
  role_id uuid NOT NULL REFERENCES app.roles(id) ON DELETE RESTRICT,
  permission_key text NOT NULL REFERENCES app.permissions(key) ON DELETE RESTRICT,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE app.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  email text NOT NULL DEFAULT '',
  display_name text NOT NULL,
  role_id uuid NOT NULL REFERENCES app.roles(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  mfa_required boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1
);

CREATE TRIGGER trg_profiles_audit_stamps
  BEFORE INSERT OR UPDATE ON app.profiles
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.user_permissions (
  user_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  permission_key text NOT NULL REFERENCES app.permissions(key) ON DELETE RESTRICT,
  granted_by uuid REFERENCES app.profiles(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_key)
);

CREATE TABLE app.audit_events (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  actor_name text NOT NULL DEFAULT 'system',
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  reason text,
  ip text,
  request_id text
);

CREATE INDEX idx_audit_events_occurred_at ON app.audit_events (occurred_at DESC);
CREATE INDEX idx_audit_events_entity ON app.audit_events (entity_type, entity_id);
CREATE INDEX idx_audit_events_actor ON app.audit_events (actor_id, occurred_at DESC);

CREATE TRIGGER trg_audit_events_immutable
  BEFORE UPDATE OR DELETE ON app.audit_events
  FOR EACH ROW EXECUTE FUNCTION private.prevent_audit_mutation();

CREATE TABLE private.idempotency (
  key text PRIMARY KEY,
  scope text NOT NULL,
  actor_id uuid,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE private.rate_limits (
  bucket_key text NOT NULL,
  window_start timestamptz NOT NULL,
  hit_count int NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket_key, window_start)
);

-- ============================================================================
-- 3. Seed permissions & 4 system roles (PRD §2, TRD §6.1) — NO real users
-- ============================================================================

INSERT INTO app.permissions (key, module, description) VALUES
  ('employees.read', 'employees', 'View employee profiles and directory'),
  ('employees.write', 'employees', 'Create, update, import, and deactivate employees'),
  ('employees.sensitive', 'employees', 'View emergency contact and masked bank/UPI references'),
  ('attendance.read', 'attendance', 'View attendance grids and summaries'),
  ('attendance.write', 'attendance', 'Mark and correct attendance records'),
  ('attendance.override_holiday', 'attendance', 'Confirm attendance overrides on weekly offs and holidays'),
  ('calendar.manage', 'calendar', 'Manage holidays and weekly off rules'),
  ('advances.read', 'advances', 'View advance requests and recovery ledger'),
  ('advances.write', 'advances', 'Create advance requests and confirm disbursements'),
  ('advances.approve', 'advances', 'Approve or reject advance requests and reverse advances'),
  ('payroll.read', 'payroll', 'View payroll periods, drafts, and finalized registers'),
  ('payroll.prepare', 'payroll', 'Generate drafts and mark payroll periods reviewed'),
  ('payroll.approve', 'payroll', 'Finalize and reopen payroll periods (requires MFA)'),
  ('payment.record', 'payments', 'Record and reverse salary payments'),
  ('export.run', 'reports', 'Export CSV, XLSX, and PDF reports (requires MFA)'),
  ('audit.view', 'admin', 'View audit trail and field-level diffs (requires MFA)'),
  ('salary.view', 'employees', 'View salary, daily rates, and compensation figures'),
  ('users.manage', 'admin', 'Invite users, manage roles, permissions, and account status (requires MFA)'),
  ('settings.manage', 'admin', 'Update system policy and business settings')
ON CONFLICT (key) DO NOTHING;

INSERT INTO app.roles (name, display_name, description, is_system) VALUES
  ('owner', 'Owner / Admin', 'Full business administration including users, audit, settings, and payroll approval', true),
  ('hr_operator', 'HR / Attendance Operator', 'Manage employees, attendance, advances, and prepare payroll drafts', true),
  ('payroll_approver', 'Payroll Approver', 'Review, finalize, and reopen payroll periods and approve advances', true),
  ('viewer_auditor', 'Viewer / Auditor', 'Read-only access to reports and dashboards', true)
ON CONFLICT (name) DO NOTHING;

-- Owner: all permissions
INSERT INTO app.role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM app.roles r
CROSS JOIN app.permissions p
WHERE r.name = 'owner'
ON CONFLICT DO NOTHING;

-- HR / Attendance Operator defaults
INSERT INTO app.role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM app.roles r
JOIN app.permissions p ON p.key IN (
  'employees.read',
  'employees.write',
  'attendance.read',
  'attendance.write',
  'advances.read',
  'advances.write',
  'payroll.read',
  'payroll.prepare'
)
WHERE r.name = 'hr_operator'
ON CONFLICT DO NOTHING;

-- Payroll Approver defaults
INSERT INTO app.role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM app.roles r
JOIN app.permissions p ON p.key IN (
  'employees.read',
  'attendance.read',
  'attendance.override_holiday',
  'advances.read',
  'advances.approve',
  'payroll.read',
  'payroll.prepare',
  'payroll.approve',
  'salary.view',
  'export.run'
)
WHERE r.name = 'payroll_approver'
ON CONFLICT DO NOTHING;

-- Viewer / Auditor defaults
INSERT INTO app.role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM app.roles r
JOIN app.permissions p ON p.key IN (
  'employees.read',
  'attendance.read',
  'advances.read',
  'payroll.read',
  'export.run'
)
WHERE r.name = 'viewer_auditor'
ON CONFLICT DO NOTHING;

-- ============================================================================
-- 4. Authorization, MFA, Redaction, Audit & Self-Escalation Helpers
-- ============================================================================

CREATE OR REPLACE FUNCTION private.has_perm(p_perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM app.profiles pr
    WHERE pr.id = auth.uid()
      AND pr.is_active = true
      AND (
        EXISTS (
          SELECT 1
          FROM app.role_permissions rp
          WHERE rp.role_id = pr.role_id
            AND rp.permission_key = p_perm
        )
        OR EXISTS (
          SELECT 1
          FROM app.user_permissions up
          WHERE up.user_id = pr.id
            AND up.permission_key = p_perm
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.require_aal2()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_aal text;
BEGIN
  v_aal := COALESCE(auth.jwt() ->> 'aal', '');
  IF v_aal <> 'aal2' THEN
    RAISE EXCEPTION 'MFA_REQUIRED: Two-factor authentication (AAL2) is required for this action'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION private.redact_jsonb(p_data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_sensitive text[] := ARRAY[
    'password', 'token', 'access_token', 'refresh_token',
    'secret', 'bank_ref', 'bank_ref_encrypted', 'otp'
  ];
  v_key text;
  v_out jsonb;
BEGIN
  IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
    RETURN p_data;
  END IF;

  v_out := p_data;
  FOREACH v_key IN ARRAY v_sensitive LOOP
    IF v_out ? v_key THEN
      v_out := jsonb_set(v_out, ARRAY[v_key], '"[REDACTED]"'::jsonb, false);
    END IF;
  END LOOP;
  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION private.write_audit(
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_before jsonb DEFAULT NULL,
  p_after jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_name text;
  v_event_id uuid;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NOT NULL THEN
    SELECT COALESCE(display_name, email, v_actor_id::text)
    INTO v_actor_name
    FROM app.profiles
    WHERE id = v_actor_id;
  END IF;

  INSERT INTO app.audit_events (
    actor_id,
    actor_name,
    action,
    entity_type,
    entity_id,
    before_data,
    after_data,
    reason
  ) VALUES (
    v_actor_id,
    COALESCE(v_actor_name, 'system'),
    p_action,
    p_entity_type,
    p_entity_id,
    private.redact_jsonb(p_before),
    private.redact_jsonb(p_after),
    p_reason
  )
  RETURNING id INTO v_event_id;

  RETURN v_event_id;
END;
$$;

-- Self-escalation & last-active-owner guards
CREATE OR REPLACE FUNCTION private.guard_profile_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid;
  v_owner_role_id uuid;
  v_remaining_owners int;
BEGIN
  v_caller := auth.uid();

  IF v_caller IS NOT NULL AND NEW.id = v_caller THEN
    IF NEW.role_id IS DISTINCT FROM OLD.role_id OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'SELF_ESCALATION_FORBIDDEN: Users cannot modify their own role or active status'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT id INTO v_owner_role_id FROM app.roles WHERE name = 'owner';

  IF OLD.role_id = v_owner_role_id AND OLD.is_active = true THEN
    IF NEW.role_id IS DISTINCT FROM v_owner_role_id OR NEW.is_active = false THEN
      SELECT count(*)
      INTO v_remaining_owners
      FROM app.profiles
      WHERE role_id = v_owner_role_id
        AND is_active = true
        AND id <> OLD.id;

      IF v_remaining_owners < 1 THEN
        RAISE EXCEPTION 'LAST_OWNER_REQUIRED: At least one active Owner must remain'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_guard
  BEFORE UPDATE ON app.profiles
  FOR EACH ROW EXECUTE FUNCTION private.guard_profile_changes();

CREATE OR REPLACE FUNCTION private.guard_user_permission_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid;
  v_target uuid;
BEGIN
  v_caller := auth.uid();
  v_target := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;

  IF v_caller IS NOT NULL AND v_target = v_caller THEN
    RAISE EXCEPTION 'SELF_ESCALATION_FORBIDDEN: Users cannot modify their own permissions'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_user_permissions_guard
  BEFORE INSERT OR UPDATE OR DELETE ON app.user_permissions
  FOR EACH ROW EXECUTE FUNCTION private.guard_user_permission_changes();

-- ============================================================================
-- 5. Enable + Force RLS and Deny-by-Default Policies
-- ============================================================================

ALTER TABLE app.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.roles FORCE ROW LEVEL SECURITY;

ALTER TABLE app.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE app.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.role_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE app.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE app.user_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.user_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE app.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.audit_events FORCE ROW LEVEL SECURITY;

ALTER TABLE private.idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.idempotency FORCE ROW LEVEL SECURITY;

ALTER TABLE private.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.rate_limits FORCE ROW LEVEL SECURITY;

-- Explicitly revoke all direct privileges from anon/authenticated on app & private tables
REVOKE ALL ON app.roles, app.permissions, app.role_permissions, app.profiles, app.user_permissions, app.audit_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON private.idempotency, private.rate_limits FROM PUBLIC, anon, authenticated;

-- RLS policies (read-only for authorized active users; zero direct DML)
CREATE POLICY roles_select_active ON app.roles
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM app.profiles pr
      WHERE pr.id = auth.uid() AND pr.is_active = true
    )
  );

CREATE POLICY permissions_select_active ON app.permissions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM app.profiles pr
      WHERE pr.id = auth.uid() AND pr.is_active = true
    )
  );

CREATE POLICY role_permissions_select_active ON app.role_permissions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM app.profiles pr
      WHERE pr.id = auth.uid() AND pr.is_active = true
    )
  );

CREATE POLICY profiles_select_self_or_admin ON app.profiles
  FOR SELECT TO authenticated
  USING (
    (id = auth.uid() AND is_active = true)
    OR private.has_perm('users.manage')
  );

CREATE POLICY user_permissions_select_self_or_admin ON app.user_permissions
  FOR SELECT TO authenticated
  USING (
    (
      user_id = auth.uid()
      AND EXISTS (SELECT 1 FROM app.profiles pr WHERE pr.id = auth.uid() AND pr.is_active = true)
    )
    OR private.has_perm('users.manage')
  );

CREATE POLICY audit_events_select_authorized ON app.audit_events
  FOR SELECT TO authenticated
  USING (
    private.has_perm('audit.view')
    AND COALESCE(auth.jwt() ->> 'aal', '') = 'aal2'
  );

-- ============================================================================
-- 6. RPC Surface in schema `api`
-- ============================================================================

CREATE OR REPLACE FUNCTION api.me()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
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
    p.last_login_at,
    r.id AS role_id,
    r.name AS role_name,
    r.display_name AS role_display_name
  INTO v_profile
  FROM app.profiles p
  JOIN app.roles r ON r.id = p.role_id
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
$$;

CREATE OR REPLACE FUNCTION api.list_users()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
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
        'last_login_at', p.last_login_at,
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
  JOIN app.roles r ON r.id = p.role_id;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION api.list_roles_matrix()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_active boolean;
BEGIN
  SELECT is_active INTO v_active FROM app.profiles WHERE id = auth.uid();
  IF COALESCE(v_active, false) = false THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Active user required' USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object(
    'roles', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'name', r.name,
          'display_name', r.display_name,
          'description', r.description,
          'is_system', r.is_system
        ) ORDER BY r.name
      ) FROM app.roles r),
      '[]'::jsonb
    ),
    'permissions', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'key', p.key,
          'module', p.module,
          'description', p.description
        ) ORDER BY p.module, p.key
      ) FROM app.permissions p),
      '[]'::jsonb
    ),
    'role_permissions', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'role_id', rp.role_id,
          'permission_key', rp.permission_key
        )
      ) FROM app.role_permissions rp),
      '[]'::jsonb
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.set_user_role(
  p_user_id uuid,
  p_role_name text,
  p_reason text,
  p_expected_version int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_new_role app.roles%ROWTYPE;
  v_old_profile app.profiles%ROWTYPE;
  v_new_profile app.profiles%ROWTYPE;
BEGIN
  IF NOT private.has_perm('users.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing users.manage permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.require_aal2();

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'SELF_ESCALATION_FORBIDDEN: Cannot change your own role'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_new_role FROM app.roles WHERE name = p_role_name;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Unknown role %', p_role_name USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old_profile FROM app.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: User profile not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_old_profile.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: User record has changed (expected %, actual %)',
      p_expected_version, v_old_profile.row_version USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.profiles
  SET role_id = v_new_role.id
  WHERE id = p_user_id
  RETURNING * INTO v_new_profile;

  PERFORM private.write_audit(
    'user.role_changed',
    'profile',
    p_user_id::text,
    jsonb_build_object('role_id', v_old_profile.role_id),
    jsonb_build_object('role_id', v_new_profile.role_id, 'role_name', v_new_role.name),
    btrim(p_reason)
  );

  RETURN jsonb_build_object(
    'id', v_new_profile.id,
    'role_id', v_new_profile.role_id,
    'role_name', v_new_role.name,
    'row_version', v_new_profile.row_version
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.set_user_permissions(
  p_user_id uuid,
  p_permission_keys text[],
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_before text[];
  v_after text[];
  v_invalid text[];
BEGIN
  IF NOT private.has_perm('users.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing users.manage permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.require_aal2();

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'SELF_ESCALATION_FORBIDDEN: Cannot modify your own permissions'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM app.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: User profile not found' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(array_agg(k), ARRAY[]::text[])
  INTO v_invalid
  FROM unnest(COALESCE(p_permission_keys, ARRAY[]::text[])) AS k
  WHERE NOT EXISTS (SELECT 1 FROM app.permissions p WHERE p.key = k);

  IF array_length(v_invalid, 1) > 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Unknown permissions: %', array_to_string(v_invalid, ', ')
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(array_agg(permission_key ORDER BY permission_key), ARRAY[]::text[])
  INTO v_before
  FROM app.user_permissions
  WHERE user_id = p_user_id;

  DELETE FROM app.user_permissions WHERE user_id = p_user_id;

  INSERT INTO app.user_permissions (user_id, permission_key, granted_by)
  SELECT p_user_id, DISTINCT_K, auth.uid()
  FROM (SELECT DISTINCT unnest(COALESCE(p_permission_keys, ARRAY[]::text[])) AS DISTINCT_K) s;

  SELECT COALESCE(array_agg(permission_key ORDER BY permission_key), ARRAY[]::text[])
  INTO v_after
  FROM app.user_permissions
  WHERE user_id = p_user_id;

  PERFORM private.write_audit(
    'user.permissions_changed',
    'profile',
    p_user_id::text,
    jsonb_build_object('extra_permissions', to_jsonb(v_before)),
    jsonb_build_object('extra_permissions', to_jsonb(v_after)),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('user_id', p_user_id, 'extra_permissions', to_jsonb(v_after));
END;
$$;

CREATE OR REPLACE FUNCTION api.set_user_active(
  p_user_id uuid,
  p_is_active boolean,
  p_reason text,
  p_expected_version int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.profiles%ROWTYPE;
  v_new app.profiles%ROWTYPE;
BEGIN
  IF NOT private.has_perm('users.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing users.manage permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.require_aal2();

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'SELF_ESCALATION_FORBIDDEN: Cannot deactivate or reactivate yourself'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: User profile not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: User record has changed (expected %, actual %)',
      p_expected_version, v_old.row_version USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.profiles
  SET is_active = p_is_active
  WHERE id = p_user_id
  RETURNING * INTO v_new;

  PERFORM private.write_audit(
    CASE WHEN p_is_active THEN 'user.activated' ELSE 'user.deactivated' END,
    'profile',
    p_user_id::text,
    jsonb_build_object('is_active', v_old.is_active),
    jsonb_build_object('is_active', v_new.is_active),
    btrim(p_reason)
  );

  RETURN jsonb_build_object(
    'id', v_new.id,
    'is_active', v_new.is_active,
    'row_version', v_new.row_version
  );
END;
$$;

REVOKE ALL ON FUNCTION api.me() FROM PUBLIC;
REVOKE ALL ON FUNCTION api.list_users() FROM PUBLIC;
REVOKE ALL ON FUNCTION api.list_roles_matrix() FROM PUBLIC;
REVOKE ALL ON FUNCTION api.set_user_role(uuid, text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.set_user_permissions(uuid, text[], text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.set_user_active(uuid, boolean, text, int) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION api.me() TO authenticated;
GRANT EXECUTE ON FUNCTION api.list_users() TO authenticated;
GRANT EXECUTE ON FUNCTION api.list_roles_matrix() TO authenticated;
GRANT EXECUTE ON FUNCTION api.set_user_role(uuid, text, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.set_user_permissions(uuid, text[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.set_user_active(uuid, boolean, text, int) TO authenticated;
