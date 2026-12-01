-- Forward-only migration: add village column to app.employees and update employee RPCs

ALTER TABLE app.employees
  ADD COLUMN IF NOT EXISTS village text NOT NULL DEFAULT '';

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
  v_village text := btrim(COALESCE(p_payload ->> 'village', ''));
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

  INSERT INTO app.employees (full_name, phone, email, village, address, photo_path, joining_date, status)
  VALUES (v_full_name, v_phone, v_email, v_village, v_address, v_photo_path, v_joining_date, 'active')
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
      'village', v_emp.village,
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
    village = COALESCE(btrim(p_payload ->> 'village'), v_old.village),
    address = COALESCE(btrim(p_payload ->> 'address'), v_old.address),
    photo_path = COALESCE(NULLIF(btrim(p_payload ->> 'photo_path'), ''), v_old.photo_path),
    joining_date = COALESCE(NULLIF(p_payload ->> 'joining_date', '')::date, v_old.joining_date)
  WHERE id = p_id
  RETURNING * INTO v_new;

  PERFORM private.write_audit(
    'employee.updated',
    'employee',
    p_id::text,
    jsonb_build_object(
      'full_name', v_old.full_name,
      'phone', v_old.phone,
      'email', v_old.email,
      'village', v_old.village
    ),
    jsonb_build_object(
      'full_name', v_new.full_name,
      'phone', v_new.phone,
      'email', v_new.email,
      'village', v_new.village
    ),
    NULLIF(btrim(p_payload ->> 'reason'), '')
  );

  RETURN jsonb_build_object('id', v_new.id, 'row_version', v_new.row_version);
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
  WHERE (
    v_q IS NULL
    OR e.full_name ILIKE '%' || v_q || '%'
    OR e.employee_code ILIKE '%' || v_q || '%'
    OR e.phone ILIKE '%' || v_q || '%'
    OR e.village ILIKE '%' || v_q || '%'
  )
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
      'village', e.village,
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
    WHERE (
      v_q IS NULL
      OR e.full_name ILIKE '%' || v_q || '%'
      OR e.employee_code ILIKE '%' || v_q || '%'
      OR e.phone ILIKE '%' || v_q || '%'
      OR e.village ILIKE '%' || v_q || '%'
    )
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
      'village', v_emp.village,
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
  v_village text;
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
    v_village := btrim(COALESCE(v_row ->> 'village', ''));
    v_cat := lower(btrim(COALESCE(v_row ->> 'category', '')));
    v_rate_txt := btrim(COALESCE(v_row ->> 'rate', ''));
    v_join_txt := btrim(COALESCE(v_row ->> 'joining_date', ''));

    IF left(v_name, 1) IN ('=', '+', '-', '@')
      OR left(v_phone, 1) IN ('=', '+', '-', '@')
      OR left(v_village, 1) IN ('=', '+', '-', '@') THEN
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
    INSERT INTO app.employees (full_name, phone, email, village, joining_date, status)
    VALUES (
      btrim(v_row ->> 'full_name'),
      btrim(COALESCE(v_row ->> 'phone', '')),
      btrim(COALESCE(v_row ->> 'email', '')),
      btrim(COALESCE(v_row ->> 'village', '')),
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
