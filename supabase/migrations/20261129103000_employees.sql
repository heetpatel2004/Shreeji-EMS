-- P2.1 Employees schema, compensation history, private storage, and RPCs
-- Requirements: EMP-01, EMP-02, EMP-03, EMP-04, E-04

CREATE SEQUENCE IF NOT EXISTS app.employee_code_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE app.departments (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  name text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1
);

CREATE TRIGGER trg_departments_audit_stamps
  BEFORE INSERT OR UPDATE ON app.departments
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.employees (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  employee_code text NOT NULL UNIQUE
    DEFAULT ('EMP-' || lpad(nextval('app.employee_code_seq')::text, 4, '0')),
  full_name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  photo_path text,
  joining_date date NOT NULL,
  exit_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'departed')),
  department_id uuid REFERENCES app.departments(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1,
  CONSTRAINT chk_employees_dates CHECK (exit_date IS NULL OR exit_date >= joining_date)
);

CREATE INDEX idx_employees_status ON app.employees (status);
CREATE INDEX idx_employees_full_name_trgm ON app.employees USING gin (full_name extensions.gin_trgm_ops);

CREATE TRIGGER trg_employees_audit_stamps
  BEFORE INSERT OR UPDATE ON app.employees
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE OR REPLACE FUNCTION private.guard_employee_invariants()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.employee_code IS DISTINCT FROM OLD.employee_code THEN
      RAISE EXCEPTION 'CODE_IMMUTABLE: employee_code cannot be changed' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'HARD_DELETE_FORBIDDEN: Employees cannot be hard-deleted; use deactivate'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_employees_invariants
  BEFORE UPDATE OR DELETE ON app.employees
  FOR EACH ROW EXECUTE FUNCTION private.guard_employee_invariants();

CREATE TABLE app.employee_private (
  employee_id uuid PRIMARY KEY REFERENCES app.employees(id) ON DELETE RESTRICT,
  emergency_contact text NOT NULL DEFAULT '',
  bank_ref_encrypted bytea,
  bank_ref_masked text NOT NULL DEFAULT '',
  id_proof_type text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1
);

CREATE TRIGGER trg_employee_private_audit_stamps
  BEFORE INSERT OR UPDATE ON app.employee_private
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.employee_compensation (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES app.employees(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('monthly', 'daily')),
  monthly_salary numeric(14,2),
  daily_rate numeric(12,2),
  effective_from date NOT NULL,
  effective_to date,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1,
  CONSTRAINT chk_comp_category_amount CHECK (
    (category = 'monthly' AND monthly_salary > 0 AND daily_rate IS NULL)
    OR (category = 'daily' AND daily_rate > 0 AND monthly_salary IS NULL)
  ),
  CONSTRAINT chk_comp_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT excl_comp_no_overlap EXCLUDE USING gist (
    employee_id WITH =,
    daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&
  )
);

CREATE INDEX idx_employee_comp_emp_from ON app.employee_compensation (employee_id, effective_from DESC);

CREATE TRIGGER trg_employee_comp_audit_stamps
  BEFORE INSERT OR UPDATE ON app.employee_compensation
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.employee_documents (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES app.employees(id) ON DELETE RESTRICT,
  doc_type text NOT NULL,
  storage_path text NOT NULL,
  uploaded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Enable + Force RLS and revoke direct DML
ALTER TABLE app.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.departments FORCE ROW LEVEL SECURITY;
ALTER TABLE app.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.employees FORCE ROW LEVEL SECURITY;
ALTER TABLE app.employee_private ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.employee_private FORCE ROW LEVEL SECURITY;
ALTER TABLE app.employee_compensation ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.employee_compensation FORCE ROW LEVEL SECURITY;
ALTER TABLE app.employee_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.employee_documents FORCE ROW LEVEL SECURITY;

REVOKE ALL ON app.departments, app.employees, app.employee_private, app.employee_compensation, app.employee_documents FROM PUBLIC, anon, authenticated;

CREATE POLICY departments_select_read ON app.departments
  FOR SELECT TO authenticated
  USING (private.has_perm('employees.read'));

CREATE POLICY employees_select_read ON app.employees
  FOR SELECT TO authenticated
  USING (private.has_perm('employees.read'));

CREATE POLICY employee_comp_select_salary ON app.employee_compensation
  FOR SELECT TO authenticated
  USING (private.has_perm('salary.view'));

CREATE POLICY employee_private_select_sensitive ON app.employee_private
  FOR SELECT TO authenticated
  USING (private.has_perm('employees.sensitive') OR private.has_perm('salary.view'));

CREATE POLICY employee_docs_select_sensitive ON app.employee_documents
  FOR SELECT TO authenticated
  USING (private.has_perm('employees.sensitive') OR private.has_perm('employees.read'));

-- Private Storage buckets (EMP-01, E-05)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('employee-photos', 'employee-photos', false, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('employee-documents', 'employee-documents', false, 5242880, ARRAY['application/pdf', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY storage_emp_photos_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'employee-photos' AND private.has_perm('employees.read'));

CREATE POLICY storage_emp_photos_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'employee-photos' AND private.has_perm('employees.write'));

CREATE POLICY storage_emp_docs_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'employee-documents' AND (private.has_perm('employees.sensitive') OR private.has_perm('employees.read')));

CREATE POLICY storage_emp_docs_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'employee-documents' AND private.has_perm('employees.write'));

-- ============================================================================
-- RPCs in schema `api`
-- ============================================================================

CREATE OR REPLACE FUNCTION api.create_employee(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name text := btrim(COALESCE(p_payload ->> 'full_name', ''));
  v_phone text := btrim(COALESCE(p_payload ->> 'phone', ''));
  v_email text := btrim(COALESCE(p_payload ->> 'email', ''));
  v_address text := btrim(COALESCE(p_payload ->> 'address', ''));
  v_photo_path text := NULLIF(btrim(COALESCE(p_payload ->> 'photo_path', '')), '');
  v_joining_date date := (p_payload ->> 'joining_date')::date;
  v_category text := btrim(COALESCE(p_payload ->> 'category', ''));
  v_rate numeric(14,2) := (p_payload ->> 'rate')::numeric(14,2);
  v_reason text := COALESCE(NULLIF(btrim(p_payload ->> 'reason'), ''), 'Initial onboarding');
  v_emp app.employees%ROWTYPE;
BEGIN
  IF NOT private.has_perm('employees.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.write permission' USING ERRCODE = 'P0001';
  END IF;

  IF v_full_name = '' OR v_joining_date IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: full_name and joining_date are required' USING ERRCODE = 'P0001';
  END IF;
  IF v_category NOT IN ('monthly', 'daily') OR v_rate IS NULL OR v_rate <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid category and positive rate are required' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app.employees (full_name, phone, email, address, photo_path, joining_date, status)
  VALUES (v_full_name, v_phone, v_email, v_address, v_photo_path, v_joining_date, 'active')
  RETURNING * INTO v_emp;

  INSERT INTO app.employee_compensation (
    employee_id, category, monthly_salary, daily_rate, effective_from, reason
  ) VALUES (
    v_emp.id,
    v_category,
    CASE WHEN v_category = 'monthly' THEN v_rate ELSE NULL END,
    CASE WHEN v_category = 'daily' THEN v_rate::numeric(12,2) ELSE NULL END,
    v_joining_date,
    v_reason
  );

  PERFORM private.write_audit(
    'employee.created',
    'employee',
    v_emp.id::text,
    NULL,
    jsonb_build_object(
      'employee_code', v_emp.employee_code,
      'full_name', v_emp.full_name,
      'joining_date', v_emp.joining_date,
      'category', v_category
    ),
    v_reason
  );

  RETURN jsonb_build_object(
    'id', v_emp.id,
    'employee_code', v_emp.employee_code,
    'row_version', v_emp.row_version
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.update_employee(
  p_id uuid,
  p_payload jsonb,
  p_expected_version int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.employees%ROWTYPE;
  v_new app.employees%ROWTYPE;
BEGIN
  IF NOT private.has_perm('employees.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.write permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.employees WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: Employee modified concurrently (expected %, actual %)',
      p_expected_version, v_old.row_version USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.employees
  SET
    full_name = COALESCE(NULLIF(btrim(p_payload ->> 'full_name'), ''), v_old.full_name),
    phone = COALESCE(btrim(p_payload ->> 'phone'), v_old.phone),
    email = COALESCE(btrim(p_payload ->> 'email'), v_old.email),
    address = COALESCE(btrim(p_payload ->> 'address'), v_old.address),
    photo_path = COALESCE(NULLIF(btrim(p_payload ->> 'photo_path'), ''), v_old.photo_path),
    joining_date = COALESCE(NULLIF(p_payload ->> 'joining_date', '')::date, v_old.joining_date)
  WHERE id = p_id
  RETURNING * INTO v_new;

  PERFORM private.write_audit(
    'employee.updated',
    'employee',
    p_id::text,
    jsonb_build_object('full_name', v_old.full_name, 'phone', v_old.phone, 'email', v_old.email),
    jsonb_build_object('full_name', v_new.full_name, 'phone', v_new.phone, 'email', v_new.email),
    NULLIF(btrim(p_payload ->> 'reason'), '')
  );

  RETURN jsonb_build_object('id', v_new.id, 'row_version', v_new.row_version);
END;
$$;

CREATE OR REPLACE FUNCTION api.deactivate_employee(
  p_id uuid,
  p_exit_date date,
  p_status text,
  p_reason text,
  p_expected_version int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.employees%ROWTYPE;
  v_new app.employees%ROWTYPE;
BEGIN
  IF NOT private.has_perm('employees.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.write permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_status NOT IN ('inactive', 'departed') OR p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid status and reason are required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.employees WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: Employee modified concurrently' USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.employees
  SET status = p_status, exit_date = p_exit_date
  WHERE id = p_id
  RETURNING * INTO v_new;

  PERFORM private.write_audit(
    'employee.deactivated',
    'employee',
    p_id::text,
    jsonb_build_object('status', v_old.status, 'exit_date', v_old.exit_date),
    jsonb_build_object('status', v_new.status, 'exit_date', v_new.exit_date),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('id', v_new.id, 'status', v_new.status, 'row_version', v_new.row_version);
END;
$$;

CREATE OR REPLACE FUNCTION api.set_compensation(
  p_employee_id uuid,
  p_category text,
  p_rate numeric,
  p_effective_from date,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp app.employees%ROWTYPE;
  v_prev app.employee_compensation%ROWTYPE;
  v_inserted app.employee_compensation%ROWTYPE;
BEGIN
  IF NOT private.has_perm('employees.write') OR NOT private.has_perm('salary.view') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Requires employees.write and salary.view' USING ERRCODE = 'P0001';
  END IF;

  IF p_category NOT IN ('monthly', 'daily') OR p_rate IS NULL OR p_rate <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid category and positive rate required' USING ERRCODE = 'P0001';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required for rate changes' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_emp FROM app.employees WHERE id = p_employee_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee not found' USING ERRCODE = 'P0001';
  END IF;

  IF p_effective_from < v_emp.joining_date THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Compensation cannot start before joining_date' USING ERRCODE = 'P0001';
  END IF;

  -- Close currently open rate segment the day before p_effective_from
  SELECT * INTO v_prev
  FROM app.employee_compensation
  WHERE employee_id = p_employee_id AND effective_to IS NULL
  ORDER BY effective_from DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF p_effective_from <= v_prev.effective_from THEN
      RAISE EXCEPTION 'OVERLAP_ERROR: New effective_from (%) must be after current segment start (%)',
        p_effective_from, v_prev.effective_from USING ERRCODE = 'P0001';
    END IF;
    UPDATE app.employee_compensation
    SET effective_to = p_effective_from - 1
    WHERE id = v_prev.id;
  END IF;

  INSERT INTO app.employee_compensation (
    employee_id, category, monthly_salary, daily_rate, effective_from, reason
  ) VALUES (
    p_employee_id,
    p_category,
    CASE WHEN p_category = 'monthly' THEN p_rate::numeric(14,2) ELSE NULL END,
    CASE WHEN p_category = 'daily' THEN p_rate::numeric(12,2) ELSE NULL END,
    p_effective_from,
    btrim(p_reason)
  )
  RETURNING * INTO v_inserted;

  PERFORM private.write_audit(
    'employee.compensation_changed',
    'employee',
    p_employee_id::text,
    CASE WHEN v_prev.id IS NOT NULL THEN jsonb_build_object('category', v_prev.category, 'effective_from', v_prev.effective_from) ELSE NULL END,
    jsonb_build_object('category', v_inserted.category, 'effective_from', v_inserted.effective_from),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('id', v_inserted.id, 'effective_from', v_inserted.effective_from);
END;
$$;

CREATE OR REPLACE FUNCTION api.employees_search(
  p_q text DEFAULT '',
  p_filters jsonb DEFAULT '{}'::jsonb,
  p_page int DEFAULT 1,
  p_page_size int DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_page int := GREATEST(1, COALESCE(p_page, 1));
  v_page_size int := LEAST(100, GREATEST(1, COALESCE(p_page_size, 25)));
  v_offset int := (v_page - 1) * v_page_size;
  v_q text := NULLIF(btrim(COALESCE(p_q, '')), '');
  v_status text := NULLIF(btrim(COALESCE(p_filters ->> 'status', '')), '');
  v_category text := NULLIF(btrim(COALESCE(p_filters ->> 'category', '')), '');
  v_can_salary boolean := private.has_perm('salary.view');
  v_total bigint;
  v_rows jsonb;
BEGIN
  IF NOT private.has_perm('employees.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)
  INTO v_total
  FROM app.employees e
  LEFT JOIN LATERAL (
    SELECT c.category
    FROM app.employee_compensation c
    WHERE c.employee_id = e.id
    ORDER BY c.effective_from DESC
    LIMIT 1
  ) cur ON true
  WHERE (v_q IS NULL OR e.full_name ILIKE '%' || v_q || '%' OR e.employee_code ILIKE '%' || v_q || '%' OR e.phone ILIKE '%' || v_q || '%')
    AND (v_status IS NULL OR e.status = v_status)
    AND (v_category IS NULL OR cur.category = v_category);

  SELECT COALESCE(jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', e.id,
      'employee_code', e.employee_code,
      'full_name', e.full_name,
      'phone', e.phone,
      'email', e.email,
      'photo_path', e.photo_path,
      'joining_date', e.joining_date,
      'exit_date', e.exit_date,
      'status', e.status,
      'category', cur.category,
      'current_rate', CASE
        WHEN v_can_salary THEN COALESCE(cur.monthly_salary, cur.daily_rate)::text
        ELSE NULL
      END,
      'row_version', e.row_version
    ) AS row_obj
    FROM app.employees e
    LEFT JOIN LATERAL (
      SELECT c.category, c.monthly_salary, c.daily_rate
      FROM app.employee_compensation c
      WHERE c.employee_id = e.id
      ORDER BY c.effective_from DESC
      LIMIT 1
    ) cur ON true
    WHERE (v_q IS NULL OR e.full_name ILIKE '%' || v_q || '%' OR e.employee_code ILIKE '%' || v_q || '%' OR e.phone ILIKE '%' || v_q || '%')
      AND (v_status IS NULL OR e.status = v_status)
      AND (v_category IS NULL OR cur.category = v_category)
    ORDER BY e.employee_code ASC
    LIMIT v_page_size OFFSET v_offset
  ) sub;

  RETURN jsonb_build_object(
    'rows', v_rows,
    'total', v_total,
    'page', v_page,
    'page_size', v_page_size
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.employee_detail(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp app.employees%ROWTYPE;
  v_can_salary boolean := private.has_perm('salary.view');
  v_can_sensitive boolean := private.has_perm('employees.sensitive') OR private.has_perm('salary.view');
  v_comp jsonb := '[]'::jsonb;
  v_priv jsonb := NULL;
BEGIN
  IF NOT private.has_perm('employees.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_emp FROM app.employees WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_can_salary THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'category', c.category,
          'monthly_salary', c.monthly_salary::text,
          'daily_rate', c.daily_rate::text,
          'effective_from', c.effective_from,
          'effective_to', c.effective_to,
          'reason', c.reason
        ) ORDER BY c.effective_from DESC
      ),
      '[]'::jsonb
    )
    INTO v_comp
    FROM app.employee_compensation c
    WHERE c.employee_id = p_id;
  END IF;

  IF v_can_sensitive THEN
    SELECT jsonb_build_object(
      'emergency_contact', ep.emergency_contact,
      'bank_ref_masked', ep.bank_ref_masked,
      'id_proof_type', ep.id_proof_type
    )
    INTO v_priv
    FROM app.employee_private ep
    WHERE ep.employee_id = p_id;
  END IF;

  RETURN jsonb_build_object(
    'employee', jsonb_build_object(
      'id', v_emp.id,
      'employee_code', v_emp.employee_code,
      'full_name', v_emp.full_name,
      'phone', v_emp.phone,
      'email', v_emp.email,
      'address', v_emp.address,
      'photo_path', v_emp.photo_path,
      'joining_date', v_emp.joining_date,
      'exit_date', v_emp.exit_date,
      'status', v_emp.status,
      'created_at', v_emp.created_at,
      'updated_at', v_emp.updated_at,
      'row_version', v_emp.row_version
    ),
    'compensation', v_comp,
    'private', v_priv
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.import_employees_dry_run(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count int;
  v_results jsonb := '[]'::jsonb;
  v_row jsonb;
  v_idx int := 0;
  v_name text;
  v_phone text;
  v_cat text;
  v_rate_txt text;
  v_rate numeric;
  v_join_txt text;
  v_join date;
  v_err text;
  v_warn text;
BEGIN
  IF NOT private.has_perm('employees.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.write permission' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: p_rows must be an array' USING ERRCODE = 'P0001';
  END IF;

  v_count := jsonb_array_length(p_rows);
  IF v_count > 2000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Maximum 2000 rows allowed per import' USING ERRCODE = 'P0001';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_idx := v_idx + 1;
    v_err := NULL;
    v_warn := NULL;
    v_name := btrim(COALESCE(v_row ->> 'full_name', ''));
    v_phone := btrim(COALESCE(v_row ->> 'phone', ''));
    v_cat := lower(btrim(COALESCE(v_row ->> 'category', '')));
    v_rate_txt := btrim(COALESCE(v_row ->> 'rate', ''));
    v_join_txt := btrim(COALESCE(v_row ->> 'joining_date', ''));

    IF left(v_name, 1) IN ('=', '+', '-', '@') OR left(v_phone, 1) IN ('=', '+', '-', '@') THEN
      v_err := 'Formula characters (=,+,-,@) rejected';
    ELSIF v_name = '' THEN
      v_err := 'full_name is required';
    ELSIF v_cat NOT IN ('monthly', 'daily') THEN
      v_err := 'category must be monthly or daily';
    ELSE
      BEGIN
        v_rate := v_rate_txt::numeric;
        IF v_rate <= 0 THEN v_err := 'rate must be > 0'; END IF;
      EXCEPTION WHEN OTHERS THEN
        v_err := 'invalid numeric rate';
      END;

      IF v_err IS NULL THEN
        BEGIN
          v_join := v_join_txt::date;
        EXCEPTION WHEN OTHERS THEN
          v_err := 'invalid joining_date (use YYYY-MM-DD)';
        END;
      END IF;
    END IF;

    IF v_err IS NULL AND v_phone <> '' AND EXISTS (
      SELECT 1 FROM app.employees e WHERE lower(e.full_name) = lower(v_name) AND e.phone = v_phone
    ) THEN
      v_warn := 'Possible duplicate employee (same name and phone)';
    END IF;

    v_results := v_results || jsonb_build_object(
      'row_number', v_idx,
      'full_name', v_name,
      'valid', v_err IS NULL,
      'error', v_err,
      'warning', v_warn
    );
  END LOOP;

  RETURN jsonb_build_object('total', v_count, 'rows', v_results);
END;
$$;

CREATE OR REPLACE FUNCTION api.import_employees_commit(p_rows jsonb, p_reason text DEFAULT 'CSV bulk import')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dry jsonb;
  v_bad int;
  v_row jsonb;
  v_inserted int := 0;
  v_emp_id uuid;
BEGIN
  IF NOT private.has_perm('employees.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.write permission' USING ERRCODE = 'P0001';
  END IF;

  v_dry := api.import_employees_dry_run(p_rows);
  SELECT count(*) INTO v_bad
  FROM jsonb_array_elements(v_dry -> 'rows') r
  WHERE (r ->> 'valid')::boolean = false;

  IF v_bad > 0 THEN
    RAISE EXCEPTION 'IMPORT_VALIDATION_FAILED: % invalid rows found', v_bad USING ERRCODE = 'P0001';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    INSERT INTO app.employees (full_name, phone, email, joining_date, status)
    VALUES (
      btrim(v_row ->> 'full_name'),
      btrim(COALESCE(v_row ->> 'phone', '')),
      btrim(COALESCE(v_row ->> 'email', '')),
      (v_row ->> 'joining_date')::date,
      COALESCE(NULLIF(btrim(v_row ->> 'status'), ''), 'active')
    )
    RETURNING id INTO v_emp_id;

    INSERT INTO app.employee_compensation (
      employee_id, category, monthly_salary, daily_rate, effective_from, reason
    ) VALUES (
      v_emp_id,
      lower(btrim(v_row ->> 'category')),
      CASE WHEN lower(btrim(v_row ->> 'category')) = 'monthly' THEN (v_row ->> 'rate')::numeric(14,2) ELSE NULL END,
      CASE WHEN lower(btrim(v_row ->> 'category')) = 'daily' THEN (v_row ->> 'rate')::numeric(12,2) ELSE NULL END,
      (v_row ->> 'joining_date')::date,
      COALESCE(NULLIF(btrim(p_reason), ''), 'CSV bulk import')
    );

    v_inserted := v_inserted + 1;
  END LOOP;

  PERFORM private.write_audit(
    'employee.bulk_imported',
    'employee',
    NULL,
    NULL,
    jsonb_build_object('inserted_count', v_inserted),
    COALESCE(NULLIF(btrim(p_reason), ''), 'CSV bulk import')
  );

  RETURN jsonb_build_object('inserted', v_inserted);
END;
$$;

REVOKE ALL ON FUNCTION api.create_employee(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.update_employee(uuid, jsonb, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.deactivate_employee(uuid, date, text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.set_compensation(uuid, text, numeric, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.employees_search(text, jsonb, int, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.employee_detail(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.import_employees_dry_run(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.import_employees_commit(jsonb, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION api.create_employee(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION api.update_employee(uuid, jsonb, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.deactivate_employee(uuid, date, text, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.set_compensation(uuid, text, numeric, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.employees_search(text, jsonb, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.employee_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION api.import_employees_dry_run(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION api.import_employees_commit(jsonb, text) TO authenticated;
