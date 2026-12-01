-- P4.1 Advances schema, FIFO recovery allocation, and RPCs
-- Requirements: ADV-01, ADV-02, ADV-03, ADV-04, E-07, E-08, E-17

CREATE SEQUENCE IF NOT EXISTS app.advance_ref_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE app.advances (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  reference text NOT NULL UNIQUE DEFAULT (
    'ADV-' || to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY') || '-' ||
    lpad(nextval('app.advance_ref_seq')::text, 5, '0')
  ),
  employee_id uuid NOT NULL REFERENCES app.employees(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  requested_on date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  disbursed_on date,
  method text NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'bank', 'upi')),
  disbursement_ref text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'requested' CHECK (
    status IN ('requested', 'approved', 'disbursed', 'rejected', 'reversed')
  ),
  approved_by uuid,
  approved_at timestamptz,
  notes text NOT NULL DEFAULT '',
  reversal_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1
);

CREATE INDEX idx_advances_emp_status ON app.advances (employee_id, status);

CREATE TRIGGER trg_advances_audit_stamps
  BEFORE INSERT OR UPDATE ON app.advances
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.advance_plans (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  employee_id uuid NOT NULL UNIQUE REFERENCES app.employees(id) ON DELETE RESTRICT,
  installment_amount numeric(14,2) NOT NULL CHECK (installment_amount > 0),
  effective_from date NOT NULL,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1
);

CREATE TRIGGER trg_advance_plans_audit_stamps
  BEFORE INSERT OR UPDATE ON app.advance_plans
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.advance_recoveries (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  advance_id uuid NOT NULL REFERENCES app.advances(id) ON DELETE RESTRICT,
  payroll_item_id uuid NOT NULL,
  revision_no int NOT NULL DEFAULT 1,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  reverses_id uuid REFERENCES app.advance_recoveries(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);

CREATE INDEX idx_advance_recoveries_adv ON app.advance_recoveries (advance_id);
CREATE UNIQUE INDEX uq_advance_recovery_posted
  ON app.advance_recoveries (advance_id, payroll_item_id, revision_no)
  WHERE status = 'posted';

ALTER TABLE app.advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.advances FORCE ROW LEVEL SECURITY;
ALTER TABLE app.advance_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.advance_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE app.advance_recoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.advance_recoveries FORCE ROW LEVEL SECURITY;

REVOKE ALL ON app.advances, app.advance_plans, app.advance_recoveries FROM PUBLIC, anon, authenticated;

CREATE POLICY advances_select_read ON app.advances
  FOR SELECT TO authenticated USING (private.has_perm('advances.read'));
CREATE POLICY advance_plans_select_read ON app.advance_plans
  FOR SELECT TO authenticated USING (private.has_perm('advances.read'));
CREATE POLICY advance_recoveries_select_read ON app.advance_recoveries
  FOR SELECT TO authenticated USING (private.has_perm('advances.read'));

CREATE OR REPLACE FUNCTION private.advance_outstanding(p_advance_id uuid)
RETURNS numeric(14,2)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN a.status <> 'disbursed' THEN 0.00::numeric(14,2)
    ELSE GREATEST(
      0.00::numeric(14,2),
      a.amount - COALESCE((
        SELECT SUM(CASE WHEN r.status = 'posted' THEN r.amount ELSE 0.00 END)
        FROM app.advance_recoveries r
        WHERE r.advance_id = a.id
      ), 0.00::numeric(14,2))
    )::numeric(14,2)
  END
  FROM app.advances a
  WHERE a.id = p_advance_id;
$$;

CREATE OR REPLACE FUNCTION private.employee_outstanding_advance(p_employee_id uuid)
RETURNS numeric(14,2)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(SUM(private.advance_outstanding(a.id)), 0.00::numeric(14,2))::numeric(14,2)
  FROM app.advances a
  WHERE a.employee_id = p_employee_id
    AND a.status = 'disbursed';
$$;

-- FIFO recovery allocation helper (oldest disbursed advance first)
CREATE OR REPLACE FUNCTION private.allocate_recovery(
  p_employee_id uuid,
  p_max_amount numeric(14,2)
)
RETURNS TABLE(advance_id uuid, reference text, allocated numeric(14,2))
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rem numeric(14,2) := GREATEST(0.00::numeric(14,2), COALESCE(p_max_amount, 0.00::numeric(14,2)));
  v_adv record;
  v_out numeric(14,2);
  v_take numeric(14,2);
BEGIN
  FOR v_adv IN
    SELECT a.id, a.reference
    FROM app.advances a
    WHERE a.employee_id = p_employee_id
      AND a.status = 'disbursed'
    ORDER BY a.disbursed_on ASC NULLS LAST, a.created_at ASC
  LOOP
    EXIT WHEN v_rem <= 0;
    v_out := private.advance_outstanding(v_adv.id);
    IF v_out > 0 THEN
      v_take := LEAST(v_rem, v_out);
      advance_id := v_adv.id;
      reference := v_adv.reference;
      allocated := v_take;
      v_rem := v_rem - v_take;
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION api.request_advance(
  p_employee_id uuid,
  p_amount numeric,
  p_requested_on date,
  p_method text DEFAULT 'cash',
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp app.employees%ROWTYPE;
  v_adv app.advances%ROWTYPE;
  v_open_bal numeric(14,2);
  v_comp_cap numeric(14,2);
  v_warnings text[] := ARRAY[]::text[];
BEGIN
  IF NOT private.has_perm('advances.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing advances.write permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 OR p_method NOT IN ('cash', 'bank', 'upi') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Positive amount and valid method required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_emp FROM app.employees WHERE id = p_employee_id;
  IF NOT FOUND OR v_emp.status <> 'active' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Employee must be active' USING ERRCODE = 'P0001';
  END IF;

  v_open_bal := private.employee_outstanding_advance(p_employee_id);
  IF v_open_bal > 0 THEN
    v_warnings := array_append(v_warnings, 'Employee already has an open advance balance of ' || v_open_bal::text);
  END IF;

  SELECT COALESCE(c.monthly_salary, c.daily_rate * 26)
  INTO v_comp_cap
  FROM app.employee_compensation c
  WHERE c.employee_id = p_employee_id AND c.effective_to IS NULL
  ORDER BY c.effective_from DESC
  LIMIT 1;

  IF v_comp_cap IS NOT NULL AND (v_open_bal + p_amount) > v_comp_cap THEN
    v_warnings := array_append(v_warnings, 'Total advance exposure exceeds 1 month benchmark rate (' || v_comp_cap::text || ')');
  END IF;

  INSERT INTO app.advances (employee_id, amount, requested_on, method, notes, status)
  VALUES (p_employee_id, p_amount::numeric(14,2), COALESCE(p_requested_on, (now() AT TIME ZONE 'Asia/Kolkata')::date), p_method, COALESCE(btrim(p_notes), ''), 'requested')
  RETURNING * INTO v_adv;

  PERFORM private.write_audit(
    'advance.requested',
    'advance',
    v_adv.id::text,
    NULL,
    jsonb_build_object('reference', v_adv.reference, 'employee_id', p_employee_id, 'amount', v_adv.amount::text),
    NULLIF(btrim(COALESCE(p_notes, '')), '')
  );

  RETURN jsonb_build_object(
    'id', v_adv.id,
    'reference', v_adv.reference,
    'status', v_adv.status,
    'warnings', to_jsonb(v_warnings),
    'row_version', v_adv.row_version
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.approve_advance(
  p_id uuid,
  p_approve boolean,
  p_reason text DEFAULT '',
  p_expected_version int DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.advances%ROWTYPE;
  v_new app.advances%ROWTYPE;
BEGIN
  IF NOT private.has_perm('advances.approve') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing advances.approve permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.advances WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Advance not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.status <> 'requested' THEN
    RAISE EXCEPTION 'INVALID_STATE: Only requested advances can be approved or rejected' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: Advance modified concurrently' USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.advances
  SET
    status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    approved_by = auth.uid(),
    approved_at = now()
  WHERE id = p_id
  RETURNING * INTO v_new;

  PERFORM private.write_audit(
    CASE WHEN p_approve THEN 'advance.approved' ELSE 'advance.rejected' END,
    'advance',
    p_id::text,
    jsonb_build_object('status', v_old.status),
    jsonb_build_object('status', v_new.status, 'reference', v_new.reference),
    NULLIF(btrim(COALESCE(p_reason, '')), '')
  );

  RETURN jsonb_build_object('id', v_new.id, 'status', v_new.status, 'row_version', v_new.row_version);
END;
$$;

CREATE OR REPLACE FUNCTION api.confirm_disbursement(
  p_id uuid,
  p_disbursed_on date,
  p_method text,
  p_reference text,
  p_expected_version int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.advances%ROWTYPE;
  v_new app.advances%ROWTYPE;
BEGIN
  IF NOT private.has_perm('advances.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing advances.write permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_method NOT IN ('cash', 'bank', 'upi') OR p_disbursed_on IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Disbursement date and valid method required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.advances WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Advance not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.status <> 'approved' THEN
    RAISE EXCEPTION 'INVALID_STATE: Only approved advances can be disbursed' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: Advance modified concurrently' USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.advances
  SET
    status = 'disbursed',
    disbursed_on = p_disbursed_on,
    method = p_method,
    disbursement_ref = COALESCE(btrim(p_reference), '')
  WHERE id = p_id
  RETURNING * INTO v_new;

  PERFORM private.write_audit(
    'advance.disbursed',
    'advance',
    p_id::text,
    jsonb_build_object('status', v_old.status),
    jsonb_build_object('status', v_new.status, 'disbursed_on', p_disbursed_on, 'amount', v_new.amount::text),
    NULLIF(btrim(COALESCE(p_reference, '')), '')
  );

  RETURN jsonb_build_object('id', v_new.id, 'status', v_new.status, 'row_version', v_new.row_version);
END;
$$;

CREATE OR REPLACE FUNCTION api.reverse_advance(
  p_id uuid,
  p_reason text,
  p_expected_version int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.advances%ROWTYPE;
  v_new app.advances%ROWTYPE;
  v_has_posted boolean;
BEGIN
  IF NOT private.has_perm('advances.approve') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing advances.approve permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required to reverse an advance' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.advances WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Advance not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: Advance modified concurrently' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM app.advance_recoveries r
    WHERE r.advance_id = p_id AND r.status = 'posted'
  ) INTO v_has_posted;

  IF v_has_posted THEN
    RAISE EXCEPTION 'RECOVERIES_EXIST: Reverse linked payroll recoveries before reversing advance'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.advances
  SET status = 'reversed', reversal_reason = btrim(p_reason)
  WHERE id = p_id
  RETURNING * INTO v_new;

  PERFORM private.write_audit(
    'advance.reversed',
    'advance',
    p_id::text,
    jsonb_build_object('status', v_old.status),
    jsonb_build_object('status', v_new.status),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('id', v_new.id, 'status', v_new.status, 'row_version', v_new.row_version);
END;
$$;

CREATE OR REPLACE FUNCTION api.set_advance_plan(
  p_employee_id uuid,
  p_installment_amount numeric,
  p_effective_from date,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_perm('advances.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing advances.write permission' USING ERRCODE = 'P0001';
  END IF;
  IF p_installment_amount IS NULL OR p_installment_amount <= 0 OR p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Positive installment amount and reason required' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app.advance_plans (employee_id, installment_amount, effective_from, reason)
  VALUES (p_employee_id, p_installment_amount::numeric(14,2), p_effective_from, btrim(p_reason))
  ON CONFLICT (employee_id) DO UPDATE SET
    installment_amount = EXCLUDED.installment_amount,
    effective_from = EXCLUDED.effective_from,
    reason = EXCLUDED.reason;

  PERFORM private.write_audit(
    'advance_plan.updated',
    'advance',
    p_employee_id::text,
    NULL,
    jsonb_build_object('installment_amount', p_installment_amount::numeric(14,2)::text, 'effective_from', p_effective_from),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('employee_id', p_employee_id, 'installment_amount', p_installment_amount::numeric(14,2)::text);
END;
$$;

CREATE OR REPLACE FUNCTION api.advance_ledger(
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
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_page int := GREATEST(1, COALESCE(p_page, 1));
  v_page_size int := LEAST(100, GREATEST(1, COALESCE(p_page_size, 25)));
  v_offset int := (v_page - 1) * v_page_size;
  v_emp_id uuid := NULLIF(p_filters ->> 'employee_id', '')::uuid;
  v_status text := NULLIF(btrim(COALESCE(p_filters ->> 'status', '')), '');
  v_q text := NULLIF(btrim(COALESCE(p_filters ->> 'q', '')), '');
  v_total bigint;
  v_rows jsonb;
  v_totals jsonb;
BEGIN
  IF NOT private.has_perm('advances.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing advances.read permission' USING ERRCODE = 'P0001';
  END IF;

  WITH base AS (
    SELECT
      a.id,
      a.reference,
      a.employee_id,
      e.employee_code,
      e.full_name,
      a.amount,
      a.requested_on,
      a.disbursed_on,
      a.method,
      a.disbursement_ref,
      a.status,
      a.notes,
      a.row_version,
      COALESCE((
        SELECT SUM(CASE WHEN r.status = 'posted' THEN r.amount ELSE 0.00 END)
        FROM app.advance_recoveries r
        WHERE r.advance_id = a.id
      ), 0.00::numeric(14,2))::numeric(14,2) AS recovered,
      private.advance_outstanding(a.id) AS outstanding,
      CASE
        WHEN a.status = 'disbursed' AND a.disbursed_on IS NOT NULL
        THEN GREATEST(0, (v_today - a.disbursed_on))
        ELSE 0
      END AS age_days
    FROM app.advances a
    JOIN app.employees e ON e.id = a.employee_id
    WHERE (v_emp_id IS NULL OR a.employee_id = v_emp_id)
      AND (v_status IS NULL OR a.status = v_status)
      AND (v_q IS NULL OR e.full_name ILIKE '%' || v_q || '%' OR a.reference ILIKE '%' || v_q || '%')
  )
  SELECT
    COUNT(*),
    jsonb_build_object(
      'original', COALESCE(SUM(amount), 0.00)::text,
      'recovered', COALESCE(SUM(recovered), 0.00)::text,
      'outstanding', COALESCE(SUM(outstanding), 0.00)::text,
      'bucket_0_30', COALESCE(SUM(CASE WHEN age_days BETWEEN 0 AND 30 THEN outstanding ELSE 0 END), 0.00)::text,
      'bucket_31_60', COALESCE(SUM(CASE WHEN age_days BETWEEN 31 AND 60 THEN outstanding ELSE 0 END), 0.00)::text,
      'bucket_61_90', COALESCE(SUM(CASE WHEN age_days BETWEEN 61 AND 90 THEN outstanding ELSE 0 END), 0.00)::text,
      'bucket_90_plus', COALESCE(SUM(CASE WHEN age_days > 90 THEN outstanding ELSE 0 END), 0.00)::text
    )
  INTO v_total, v_totals
  FROM base;

  WITH base AS (
    SELECT
      a.id,
      a.reference,
      a.employee_id,
      e.employee_code,
      e.full_name,
      a.amount,
      a.requested_on,
      a.disbursed_on,
      a.method,
      a.disbursement_ref,
      a.status,
      a.notes,
      a.row_version,
      COALESCE((
        SELECT SUM(CASE WHEN r.status = 'posted' THEN r.amount ELSE 0.00 END)
        FROM app.advance_recoveries r
        WHERE r.advance_id = a.id
      ), 0.00::numeric(14,2))::numeric(14,2) AS recovered,
      private.advance_outstanding(a.id) AS outstanding,
      CASE
        WHEN a.status = 'disbursed' AND a.disbursed_on IS NOT NULL
        THEN GREATEST(0, (v_today - a.disbursed_on))
        ELSE 0
      END AS age_days
    FROM app.advances a
    JOIN app.employees e ON e.id = a.employee_id
    WHERE (v_emp_id IS NULL OR a.employee_id = v_emp_id)
      AND (v_status IS NULL OR a.status = v_status)
      AND (v_q IS NULL OR e.full_name ILIKE '%' || v_q || '%' OR a.reference ILIKE '%' || v_q || '%')
    ORDER BY a.requested_on DESC, a.created_at DESC
    LIMIT v_page_size OFFSET v_offset
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', id,
      'reference', reference,
      'employee_id', employee_id,
      'employee_code', employee_code,
      'full_name', full_name,
      'amount', amount::text,
      'recovered', recovered::text,
      'outstanding', outstanding::text,
      'requested_on', requested_on,
      'disbursed_on', disbursed_on,
      'method', method,
      'disbursement_ref', disbursement_ref,
      'status', status,
      'notes', notes,
      'age_days', age_days,
      'row_version', row_version
    )
  ), '[]'::jsonb)
  INTO v_rows
  FROM base;

  RETURN jsonb_build_object(
    'rows', v_rows,
    'total', v_total,
    'page', v_page,
    'page_size', v_page_size,
    'totals', v_totals
  );
END;
$$;

REVOKE ALL ON FUNCTION api.request_advance(uuid, numeric, date, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.approve_advance(uuid, boolean, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.confirm_disbursement(uuid, date, text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.reverse_advance(uuid, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.set_advance_plan(uuid, numeric, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.advance_ledger(jsonb, int, int) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION api.request_advance(uuid, numeric, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.approve_advance(uuid, boolean, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.confirm_disbursement(uuid, date, text, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.reverse_advance(uuid, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.set_advance_plan(uuid, numeric, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.advance_ledger(jsonb, int, int) TO authenticated;
