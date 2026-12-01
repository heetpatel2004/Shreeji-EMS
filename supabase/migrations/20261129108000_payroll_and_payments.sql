-- P5.2, P5.3, P5.5 Payroll periods, immutable revisions, finalization, reopen & salary payments
-- Requirements: PAY-05, PAY-06, PAY-07, PAY-08, PAY-09, PAY-10, E-18, E-19, E-20, E-21

CREATE TABLE app.payroll_periods (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  period_start date NOT NULL,
  period_end date NOT NULL,
  label text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'draft', 'reviewed', 'finalized', 'closed')),
  calendar_version int NOT NULL REFERENCES app.calendar_versions(version) ON DELETE RESTRICT,
  settings_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  finalized_by uuid,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1,
  CONSTRAINT chk_payroll_period_dates CHECK (period_end >= period_start),
  CONSTRAINT uq_payroll_period_range UNIQUE (period_start, period_end),
  CONSTRAINT excl_payroll_period_no_overlap EXCLUDE USING gist (
    daterange(period_start, period_end, '[]') WITH &&
  )
);

CREATE TRIGGER trg_payroll_periods_audit_stamps
  BEFORE INSERT OR UPDATE ON app.payroll_periods
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.payroll_items (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  period_id uuid NOT NULL REFERENCES app.payroll_periods(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES app.employees(id) ON DELETE RESTRICT,
  current_revision int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'reviewed', 'finalized', 'partially_paid', 'paid', 'reversed')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1,
  CONSTRAINT uq_payroll_item_period_emp UNIQUE (period_id, employee_id)
);

CREATE INDEX idx_payroll_items_period_status ON app.payroll_items (period_id, status);

CREATE TRIGGER trg_payroll_items_audit_stamps
  BEFORE INSERT OR UPDATE ON app.payroll_items
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

-- Link advance_recoveries.payroll_item_id now that payroll_items exists
ALTER TABLE app.advance_recoveries
  ADD CONSTRAINT fk_advance_recoveries_item
  FOREIGN KEY (payroll_item_id) REFERENCES app.payroll_items(id) ON DELETE RESTRICT;

CREATE TABLE app.payroll_item_revisions (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  payroll_item_id uuid NOT NULL REFERENCES app.payroll_items(id) ON DELETE RESTRICT,
  revision_no int NOT NULL,
  category text NOT NULL CHECK (category IN ('monthly', 'daily')),
  scheduled_days int NOT NULL,
  payable_days numeric(10,2) NOT NULL,
  gross numeric(14,2) NOT NULL,
  recovery numeric(14,2) NOT NULL,
  net numeric(14,2) NOT NULL,
  calc_snapshot jsonb NOT NULL,
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  blocking_issues jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_current boolean NOT NULL DEFAULT true,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CONSTRAINT uq_payroll_item_revision UNIQUE (payroll_item_id, revision_no)
);

-- Revisions become strictly immutable once finalized (TRD §6.4, ADR-005, AT-06)
CREATE OR REPLACE FUNCTION private.guard_finalized_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.finalized_at IS NOT NULL THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'FINALIZED_IMMUTABLE: Finalized payroll revisions cannot be deleted' USING ERRCODE = 'P0001';
    END IF;
    -- Allow ONLY toggling is_current during reopen (which creates revision n+1)
    IF NEW.gross IS DISTINCT FROM OLD.gross
       OR NEW.recovery IS DISTINCT FROM OLD.recovery
       OR NEW.net IS DISTINCT FROM OLD.net
       OR NEW.calc_snapshot IS DISTINCT FROM OLD.calc_snapshot
       OR NEW.payable_days IS DISTINCT FROM OLD.payable_days
       OR NEW.scheduled_days IS DISTINCT FROM OLD.scheduled_days
       OR NEW.finalized_at IS DISTINCT FROM OLD.finalized_at THEN
      RAISE EXCEPTION 'FINALIZED_IMMUTABLE: Finalized payroll revision values are locked' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_payroll_revision_immutable
  BEFORE UPDATE OR DELETE ON app.payroll_item_revisions
  FOR EACH ROW EXECUTE FUNCTION private.guard_finalized_revision();

CREATE TABLE app.payroll_item_lines (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  revision_id uuid NOT NULL REFERENCES app.payroll_item_revisions(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('earning', 'deduction', 'recovery')),
  code text NOT NULL,
  amount numeric(14,2) NOT NULL
);

CREATE TABLE app.salary_payments (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  payroll_item_id uuid NOT NULL REFERENCES app.payroll_items(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  paid_on date NOT NULL,
  method text NOT NULL CHECK (method IN ('cash', 'bank', 'upi')),
  reference text NOT NULL DEFAULT '',
  recorded_by uuid,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  reverses_id uuid REFERENCES app.salary_payments(id) ON DELETE RESTRICT,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_salary_payments_item ON app.salary_payments (payroll_item_id);

ALTER TABLE app.payroll_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.payroll_periods FORCE ROW LEVEL SECURITY;
ALTER TABLE app.payroll_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.payroll_items FORCE ROW LEVEL SECURITY;
ALTER TABLE app.payroll_item_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.payroll_item_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE app.payroll_item_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.payroll_item_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE app.salary_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.salary_payments FORCE ROW LEVEL SECURITY;

REVOKE ALL ON app.payroll_periods, app.payroll_items, app.payroll_item_revisions, app.payroll_item_lines, app.salary_payments FROM PUBLIC, anon, authenticated;

CREATE POLICY payroll_periods_select ON app.payroll_periods
  FOR SELECT TO authenticated USING (private.has_perm('payroll.read'));
CREATE POLICY payroll_items_select ON app.payroll_items
  FOR SELECT TO authenticated USING (private.has_perm('payroll.read'));
CREATE POLICY payroll_revisions_select ON app.payroll_item_revisions
  FOR SELECT TO authenticated USING (private.has_perm('payroll.read') AND private.has_perm('salary.view'));
CREATE POLICY payroll_lines_select ON app.payroll_item_lines
  FOR SELECT TO authenticated USING (private.has_perm('payroll.read') AND private.has_perm('salary.view'));
CREATE POLICY salary_payments_select ON app.salary_payments
  FOR SELECT TO authenticated USING (private.has_perm('payroll.read') AND private.has_perm('salary.view'));

CREATE OR REPLACE VIEW app.payroll_item_balance AS
SELECT
  pi.id AS payroll_item_id,
  pi.period_id,
  pi.employee_id,
  r.net,
  COALESCE((
    SELECT SUM(CASE WHEN sp.status = 'posted' THEN sp.amount ELSE 0.00 END)
    FROM app.salary_payments sp
    WHERE sp.payroll_item_id = pi.id
  ), 0.00::numeric(14,2))::numeric(14,2) AS paid_amount,
  GREATEST(
    0.00::numeric(14,2),
    r.net - COALESCE((
      SELECT SUM(CASE WHEN sp.status = 'posted' THEN sp.amount ELSE 0.00 END)
      FROM app.salary_payments sp
      WHERE sp.payroll_item_id = pi.id
    ), 0.00::numeric(14,2))
  )::numeric(14,2) AS outstanding_amount
FROM app.payroll_items pi
JOIN app.payroll_item_revisions r
  ON r.payroll_item_id = pi.id AND r.is_current = true;

-- ============================================================================
-- RPCs in schema `api`
-- ============================================================================

CREATE OR REPLACE FUNCTION api.list_payroll_periods()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_can_salary boolean := private.has_perm('salary.view');
  v_rows jsonb;
BEGIN
  IF NOT private.has_perm('payroll.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'label', p.label,
      'period_start', p.period_start,
      'period_end', p.period_end,
      'status', p.status,
      'calendar_version', p.calendar_version,
      'finalized_at', p.finalized_at,
      'employee_count', (SELECT COUNT(*) FROM app.payroll_items pi WHERE pi.period_id = p.id),
      'gross_total', CASE WHEN v_can_salary THEN COALESCE((
        SELECT SUM(r.gross) FROM app.payroll_items pi
        JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
        WHERE pi.period_id = p.id
      ), 0.00)::text ELSE NULL END,
      'recovery_total', CASE WHEN v_can_salary THEN COALESCE((
        SELECT SUM(r.recovery) FROM app.payroll_items pi
        JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
        WHERE pi.period_id = p.id
      ), 0.00)::text ELSE NULL END,
      'net_total', CASE WHEN v_can_salary THEN COALESCE((
        SELECT SUM(r.net) FROM app.payroll_items pi
        JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
        WHERE pi.period_id = p.id
      ), 0.00)::text ELSE NULL END,
      'paid_total', CASE WHEN v_can_salary THEN COALESCE((
        SELECT SUM(b.paid_amount) FROM app.payroll_item_balance b WHERE b.period_id = p.id
      ), 0.00)::text ELSE NULL END
    ) ORDER BY p.period_start DESC
  ), '[]'::jsonb)
  INTO v_rows
  FROM app.payroll_periods p;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION api.create_payroll_period(
  p_start date,
  p_end date,
  p_label text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cal_ver int;
  v_settings jsonb;
  v_period app.payroll_periods%ROWTYPE;
BEGIN
  IF NOT private.has_perm('payroll.prepare') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.prepare permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT MAX(version) INTO v_cal_ver FROM app.calendar_versions;
  SELECT to_jsonb(s) INTO v_settings FROM app.app_settings s ORDER BY settings_version DESC LIMIT 1;

  INSERT INTO app.payroll_periods (period_start, period_end, label, status, calendar_version, settings_snapshot)
  VALUES (p_start, p_end, btrim(p_label), 'open', v_cal_ver, COALESCE(v_settings, '{}'::jsonb))
  RETURNING * INTO v_period;

  PERFORM private.write_audit(
    'payroll.period_created',
    'payroll_period',
    v_period.id::text,
    NULL,
    jsonb_build_object('label', v_period.label, 'period_start', p_start, 'period_end', p_end),
    'Created payroll period'
  );

  RETURN to_jsonb(v_period);
END;
$$;

CREATE OR REPLACE FUNCTION api.preflight_check(p_period_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period app.payroll_periods%ROWTYPE;
  v_issues jsonb := '[]'::jsonb;
  v_rec record;
BEGIN
  IF NOT private.has_perm('payroll.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_period FROM app.payroll_periods WHERE id = p_period_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll period not found' USING ERRCODE = 'P0001';
  END IF;

  -- 1. Missing attendance on scheduled days
  FOR v_rec IN
    SELECT e.id AS employee_id, e.employee_code, e.full_name, d::date AS missing_date
    FROM app.employees e
    CROSS JOIN LATERAL private.scheduled_days(
      GREATEST(v_period.period_start, e.joining_date),
      LEAST(v_period.period_end, COALESCE(e.exit_date, v_period.period_end)),
      v_period.calendar_version
    ) d
    WHERE e.joining_date <= v_period.period_end
      AND (e.exit_date IS NULL OR e.exit_date >= v_period.period_start)
      AND e.status <> 'inactive'
      AND NOT EXISTS (SELECT 1 FROM app.attendance a WHERE a.employee_id = e.id AND a.work_date = d::date)
    ORDER BY d::date, e.employee_code
    LIMIT 100
  LOOP
    v_issues := v_issues || jsonb_build_object(
      'type', 'missing_attendance',
      'severity', 'blocking',
      'message', v_rec.full_name || ' (' || v_rec.employee_code || ') missing attendance on ' || v_rec.missing_date::text,
      'link', '/attendance/daily?date=' || v_rec.missing_date::text
    );
  END LOOP;

  -- 2. Unresolved advances (requested or approved-not-disbursed)
  FOR v_rec IN
    SELECT a.id, a.reference, e.full_name, a.status
    FROM app.advances a
    JOIN app.employees e ON e.id = a.employee_id
    WHERE a.status IN ('requested', 'approved')
      AND a.requested_on <= v_period.period_end
  LOOP
    v_issues := v_issues || jsonb_build_object(
      'type', 'unresolved_advance',
      'severity', 'warning',
      'message', 'Advance ' || v_rec.reference || ' for ' || v_rec.full_name || ' is ' || v_rec.status,
      'link', '/advances/' || v_rec.id::text
    );
  END LOOP;

  RETURN jsonb_build_object(
    'period_id', p_period_id,
    'blocking_count', (SELECT COUNT(*) FROM jsonb_array_elements(v_issues) i WHERE i ->> 'severity' = 'blocking'),
    'warning_count', (SELECT COUNT(*) FROM jsonb_array_elements(v_issues) i WHERE i ->> 'severity' = 'warning'),
    'issues', v_issues
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.generate_draft(
  p_period_id uuid,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing_idem jsonb;
  v_period app.payroll_periods%ROWTYPE;
  v_emp record;
  v_calc jsonb;
  v_item_id uuid;
  v_cur_rev int;
  v_rev_id uuid;
  v_count int := 0;
  v_result jsonb;
BEGIN
  IF NOT private.has_perm('payroll.prepare') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.prepare permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT result INTO v_existing_idem
    FROM private.idempotency
    WHERE key = 'generate_draft:' || p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_idem;
    END IF;
  END IF;

  SELECT * INTO v_period FROM app.payroll_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll period not found' USING ERRCODE = 'P0001';
  END IF;
  IF v_period.status IN ('finalized', 'closed') THEN
    RAISE EXCEPTION 'PERIOD_LOCKED: Cannot regenerate draft on finalized period' USING ERRCODE = 'P0001';
  END IF;

  FOR v_emp IN
    SELECT e.id
    FROM app.employees e
    WHERE e.joining_date <= v_period.period_end
      AND (e.exit_date IS NULL OR e.exit_date >= v_period.period_start)
      AND e.status <> 'inactive'
    ORDER BY e.employee_code
  LOOP
    v_calc := private.calc_employee_payroll(v_emp.id, v_period.period_start, v_period.period_end, v_period.calendar_version, NULL);

    INSERT INTO app.payroll_items (period_id, employee_id, current_revision, status)
    VALUES (p_period_id, v_emp.id, 1, 'draft')
    ON CONFLICT (period_id, employee_id) DO UPDATE SET status = 'draft'
    RETURNING id, current_revision INTO v_item_id, v_cur_rev;

    -- Replace DRAFT revision values only (never touches finalized revisions or advance_recoveries)
    INSERT INTO app.payroll_item_revisions (
      payroll_item_id, revision_no, category, scheduled_days, payable_days,
      gross, recovery, net, calc_snapshot, warnings, blocking_issues, is_current, created_by
    ) VALUES (
      v_item_id,
      v_cur_rev,
      v_calc ->> 'category',
      (v_calc ->> 'scheduled_days')::int,
      (v_calc ->> 'payable_days')::numeric(10,2),
      (v_calc ->> 'gross')::numeric(14,2),
      (v_calc ->> 'recovery')::numeric(14,2),
      (v_calc ->> 'net')::numeric(14,2),
      v_calc -> 'snapshot',
      v_calc -> 'warnings',
      v_calc -> 'blocking_issues',
      true,
      auth.uid()
    )
    ON CONFLICT (payroll_item_id, revision_no) DO UPDATE SET
      category = EXCLUDED.category,
      scheduled_days = EXCLUDED.scheduled_days,
      payable_days = EXCLUDED.payable_days,
      gross = EXCLUDED.gross,
      recovery = EXCLUDED.recovery,
      net = EXCLUDED.net,
      calc_snapshot = EXCLUDED.calc_snapshot,
      warnings = EXCLUDED.warnings,
      blocking_issues = EXCLUDED.blocking_issues,
      is_current = true
    WHERE app.payroll_item_revisions.finalized_at IS NULL
    RETURNING id INTO v_rev_id;

    DELETE FROM app.payroll_item_lines WHERE revision_id = v_rev_id;
    INSERT INTO app.payroll_item_lines (revision_id, kind, code, amount)
    VALUES
      (v_rev_id, 'earning', 'GROSS', (v_calc ->> 'gross')::numeric(14,2)),
      (v_rev_id, 'recovery', 'ADVANCE_RECOVERY', (v_calc ->> 'recovery')::numeric(14,2));

    v_count := v_count + 1;
  END LOOP;

  UPDATE app.payroll_periods SET status = 'draft' WHERE id = p_period_id;

  v_result := jsonb_build_object('period_id', p_period_id, 'items_generated', v_count);

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    INSERT INTO private.idempotency (key, scope, actor_id, result)
    VALUES ('generate_draft:' || p_idempotency_key, 'generate_draft', auth.uid(), v_result)
    ON CONFLICT (key) DO NOTHING;
  END IF;

  PERFORM private.write_audit(
    'payroll.draft_generated',
    'payroll_period',
    p_period_id::text,
    NULL,
    v_result,
    'Generated payroll draft'
  );

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION api.mark_reviewed(p_period_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period app.payroll_periods%ROWTYPE;
  v_blocking int;
BEGIN
  IF NOT private.has_perm('payroll.prepare') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.prepare permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_period FROM app.payroll_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll period not found' USING ERRCODE = 'P0001';
  END IF;
  IF v_period.status <> 'draft' THEN
    RAISE EXCEPTION 'INVALID_STATE: Only draft periods can be marked reviewed' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*) INTO v_blocking
  FROM app.payroll_items pi
  JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
  WHERE pi.period_id = p_period_id
    AND jsonb_array_length(r.blocking_issues) > 0;

  IF v_blocking > 0 THEN
    RAISE EXCEPTION 'BLOCKING_ISSUES: % employees have blocking issues (unmarked attendance or missing rates)', v_blocking
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.payroll_items SET status = 'reviewed' WHERE period_id = p_period_id AND status = 'draft';
  UPDATE app.payroll_periods SET status = 'reviewed' WHERE id = p_period_id;

  PERFORM private.write_audit(
    'payroll.marked_reviewed',
    'payroll_period',
    p_period_id::text,
    jsonb_build_object('status', 'draft'),
    jsonb_build_object('status', 'reviewed'),
    'Marked payroll period reviewed'
  );

  RETURN jsonb_build_object('period_id', p_period_id, 'status', 'reviewed');
END;
$$;

CREATE OR REPLACE FUNCTION api.finalize_payroll(
  p_period_id uuid,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing_idem jsonb;
  v_period app.payroll_periods%ROWTYPE;
  v_item record;
  v_alloc record;
  v_blocking int;
  v_total_gross numeric(14,2) := 0;
  v_total_recovery numeric(14,2) := 0;
  v_total_net numeric(14,2) := 0;
  v_emp_count int := 0;
  v_result jsonb;
BEGIN
  IF NOT private.has_perm('payroll.approve') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.approve permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.require_aal2();

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT result INTO v_existing_idem
    FROM private.idempotency
    WHERE key = 'finalize_payroll:' || p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_idem;
    END IF;
  END IF;

  -- Step 1: Lock period and items
  SELECT * INTO v_period FROM app.payroll_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll period not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_period.status IN ('finalized', 'closed') THEN
    RETURN jsonb_build_object('period_id', p_period_id, 'status', v_period.status, 'already_finalized', true);
  END IF;

  IF v_period.status <> 'reviewed' THEN
    RAISE EXCEPTION 'INVALID_STATE: Payroll period must be reviewed before finalization' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*) INTO v_blocking
  FROM app.payroll_items pi
  JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
  WHERE pi.period_id = p_period_id
    AND jsonb_array_length(r.blocking_issues) > 0;

  IF v_blocking > 0 THEN
    RAISE EXCEPTION 'BLOCKING_ISSUES: Cannot finalize with % unresolved blocking issues', v_blocking
      USING ERRCODE = 'P0001';
  END IF;

  -- Steps 3-5: Lock each item & its current revision, allocate FIFO recoveries, freeze immutable snapshots
  FOR v_item IN
    SELECT pi.id AS item_id, pi.employee_id, pi.current_revision, r.id AS rev_id, r.gross, r.recovery, r.net
    FROM app.payroll_items pi
    JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
    WHERE pi.period_id = p_period_id
    ORDER BY pi.id
    FOR UPDATE OF pi, r
  LOOP
    -- Lock employee's disbursed advances before FIFO allocation
    PERFORM 1 FROM app.advances a WHERE a.employee_id = v_item.employee_id AND a.status = 'disbursed' FOR UPDATE;

    IF v_item.recovery > 0 THEN
      FOR v_alloc IN
        SELECT * FROM private.allocate_recovery(v_item.employee_id, v_item.recovery)
      LOOP
        INSERT INTO app.advance_recoveries (advance_id, payroll_item_id, revision_no, amount, status, created_by)
        VALUES (v_alloc.advance_id, v_item.item_id, v_item.current_revision, v_alloc.allocated, 'posted', auth.uid());
      END LOOP;
    END IF;

    UPDATE app.payroll_item_revisions SET finalized_at = now() WHERE id = v_item.rev_id;
    UPDATE app.payroll_items SET status = 'finalized' WHERE id = v_item.item_id;

    v_total_gross := v_total_gross + v_item.gross;
    v_total_recovery := v_total_recovery + v_item.recovery;
    v_total_net := v_total_net + v_item.net;
    v_emp_count := v_emp_count + 1;
  END LOOP;

  UPDATE app.payroll_periods
  SET status = 'finalized', finalized_by = auth.uid(), finalized_at = now()
  WHERE id = p_period_id;

  v_result := jsonb_build_object(
    'period_id', p_period_id,
    'status', 'finalized',
    'employees', v_emp_count,
    'gross_total', v_total_gross::text,
    'recovery_total', v_total_recovery::text,
    'net_total', v_total_net::text
  );

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    INSERT INTO private.idempotency (key, scope, actor_id, result)
    VALUES ('finalize_payroll:' || p_idempotency_key, 'finalize_payroll', auth.uid(), v_result)
    ON CONFLICT (key) DO NOTHING;
  END IF;

  -- Step 6: Audit event in same transaction
  PERFORM private.write_audit(
    'payroll.finalized',
    'payroll_period',
    p_period_id::text,
    jsonb_build_object('status', 'reviewed'),
    v_result,
    'Payroll period finalized'
  );

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION api.reopen_payroll(
  p_period_id uuid,
  p_reason text,
  p_confirm_reverse_recoveries boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period app.payroll_periods%ROWTYPE;
  v_item record;
  v_has_recoveries boolean;
  v_rev_rec record;
BEGIN
  IF NOT private.has_perm('payroll.approve') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.approve permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.require_aal2();

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required to reopen payroll' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_period FROM app.payroll_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND OR v_period.status <> 'finalized' THEN
    RAISE EXCEPTION 'INVALID_STATE: Only finalized payroll periods can be reopened' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM app.advance_recoveries ar
    JOIN app.payroll_items pi ON pi.id = ar.payroll_item_id
    WHERE pi.period_id = p_period_id AND ar.status = 'posted'
  ) INTO v_has_recoveries;

  IF v_has_recoveries AND NOT COALESCE(p_confirm_reverse_recoveries, false) THEN
    RAISE EXCEPTION 'CONFIRM_REVERSAL_REQUIRED: Reopening will reverse posted advance recoveries' USING ERRCODE = 'P0001';
  END IF;

  -- Reverse posted recoveries via explicit reversal rows (never delete)
  FOR v_rev_rec IN
    SELECT ar.*
    FROM app.advance_recoveries ar
    JOIN app.payroll_items pi ON pi.id = ar.payroll_item_id
    WHERE pi.period_id = p_period_id AND ar.status = 'posted'
    FOR UPDATE OF ar
  LOOP
    UPDATE app.advance_recoveries SET status = 'reversed' WHERE id = v_rev_rec.id;
    INSERT INTO app.advance_recoveries (advance_id, payroll_item_id, revision_no, amount, status, reverses_id, created_by)
    VALUES (v_rev_rec.advance_id, v_rev_rec.payroll_item_id, v_rev_rec.revision_no, v_rev_rec.amount, 'reversed', v_rev_rec.id, auth.uid());
  END LOOP;

  -- Create revision n+1 as draft while keeping prior finalized revision immutable
  FOR v_item IN
    SELECT pi.id AS item_id, pi.current_revision, r.*
    FROM app.payroll_items pi
    JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
    WHERE pi.period_id = p_period_id
    FOR UPDATE OF pi, r
  LOOP
    UPDATE app.payroll_item_revisions SET is_current = false WHERE id = v_item.id;
    INSERT INTO app.payroll_item_revisions (
      payroll_item_id, revision_no, category, scheduled_days, payable_days,
      gross, recovery, net, calc_snapshot, warnings, blocking_issues, is_current, created_by
    ) VALUES (
      v_item.item_id, v_item.current_revision + 1, v_item.category, v_item.scheduled_days,
      v_item.payable_days, v_item.gross, v_item.recovery, v_item.net,
      v_item.calc_snapshot, v_item.warnings, v_item.blocking_issues, true, auth.uid()
    );
    UPDATE app.payroll_items
    SET current_revision = v_item.current_revision + 1, status = 'draft'
    WHERE id = v_item.item_id;
  END LOOP;

  UPDATE app.payroll_periods SET status = 'draft' WHERE id = p_period_id;

  PERFORM private.write_audit(
    'payroll.reopened',
    'payroll_period',
    p_period_id::text,
    jsonb_build_object('status', 'finalized'),
    jsonb_build_object('status', 'draft'),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('period_id', p_period_id, 'status', 'draft');
END;
$$;

CREATE OR REPLACE FUNCTION api.payroll_register(
  p_period_id uuid,
  p_filters jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period app.payroll_periods%ROWTYPE;
  v_cat text := NULLIF(btrim(COALESCE(p_filters ->> 'category', '')), '');
  v_can_salary boolean := private.has_perm('salary.view');
  v_rows jsonb;
  v_totals jsonb;
BEGIN
  IF NOT private.has_perm('payroll.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_period FROM app.payroll_periods WHERE id = p_period_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll period not found' USING ERRCODE = 'P0001';
  END IF;

  WITH items AS (
    SELECT
      pi.id AS payroll_item_id,
      pi.employee_id,
      e.employee_code,
      e.full_name,
      pi.current_revision,
      pi.status,
      r.category,
      r.scheduled_days,
      r.payable_days,
      r.gross,
      r.recovery,
      r.net,
      r.warnings,
      r.blocking_issues,
      b.paid_amount,
      b.outstanding_amount
    FROM app.payroll_items pi
    JOIN app.employees e ON e.id = pi.employee_id
    JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
    JOIN app.payroll_item_balance b ON b.payroll_item_id = pi.id
    WHERE pi.period_id = p_period_id
      AND (v_cat IS NULL OR r.category = v_cat)
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'payroll_item_id', payroll_item_id,
        'employee_id', employee_id,
        'employee_code', employee_code,
        'full_name', full_name,
        'current_revision', current_revision,
        'status', status,
        'category', category,
        'scheduled_days', scheduled_days,
        'payable_days', payable_days::text,
        'gross', CASE WHEN v_can_salary THEN gross::text ELSE NULL END,
        'recovery', CASE WHEN v_can_salary THEN recovery::text ELSE NULL END,
        'net', CASE WHEN v_can_salary THEN net::text ELSE NULL END,
        'paid_amount', CASE WHEN v_can_salary THEN paid_amount::text ELSE NULL END,
        'outstanding_amount', CASE WHEN v_can_salary THEN outstanding_amount::text ELSE NULL END,
        'warnings', warnings,
        'blocking_issues', blocking_issues
      ) ORDER BY employee_code
    ), '[]'::jsonb),
    jsonb_build_object(
      'gross', CASE WHEN v_can_salary THEN COALESCE(SUM(gross), 0.00)::text ELSE NULL END,
      'recovery', CASE WHEN v_can_salary THEN COALESCE(SUM(recovery), 0.00)::text ELSE NULL END,
      'net', CASE WHEN v_can_salary THEN COALESCE(SUM(net), 0.00)::text ELSE NULL END,
      'paid_amount', CASE WHEN v_can_salary THEN COALESCE(SUM(paid_amount), 0.00)::text ELSE NULL END,
      'outstanding_amount', CASE WHEN v_can_salary THEN COALESCE(SUM(outstanding_amount), 0.00)::text ELSE NULL END
    )
  INTO v_rows, v_totals
  FROM items;

  RETURN jsonb_build_object(
    'period', to_jsonb(v_period),
    'rows', v_rows,
    'totals', v_totals
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.payroll_preview(p_item_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row record;
BEGIN
  IF NOT (private.has_perm('payroll.read') AND private.has_perm('salary.view')) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Requires payroll.read and salary.view' USING ERRCODE = 'P0001';
  END IF;

  SELECT
    pi.id,
    pi.current_revision,
    pi.status,
    e.employee_code,
    e.full_name,
    r.category,
    r.scheduled_days,
    r.payable_days,
    r.gross,
    r.recovery,
    r.net,
    r.calc_snapshot,
    r.warnings,
    r.blocking_issues
  INTO v_row
  FROM app.payroll_items pi
  JOIN app.employees e ON e.id = pi.employee_id
  JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
  WHERE pi.id = p_item_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll item not found' USING ERRCODE = 'P0001';
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION api.record_payment(
  p_payroll_item_id uuid,
  p_amount numeric,
  p_paid_on date,
  p_method text,
  p_reference text,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing_idem jsonb;
  v_item app.payroll_items%ROWTYPE;
  v_bal record;
  v_pay app.salary_payments%ROWTYPE;
  v_new_paid numeric(14,2);
  v_new_status text;
  v_result jsonb;
BEGIN
  IF NOT private.has_perm('payment.record') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payment.record permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT result INTO v_existing_idem
    FROM private.idempotency
    WHERE key = 'record_payment:' || p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_idem;
    END IF;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 OR p_method NOT IN ('cash', 'bank', 'upi') OR p_paid_on IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Positive amount, date, and valid method required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_item FROM app.payroll_items WHERE id = p_payroll_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll item not found' USING ERRCODE = 'P0001';
  END IF;
  IF v_item.status NOT IN ('finalized', 'partially_paid') THEN
    RAISE EXCEPTION 'INVALID_STATE: Payments require a finalized payroll item' USING ERRCODE = 'P0001';
  END IF;

  SELECT net, paid_amount INTO v_bal FROM app.payroll_item_balance WHERE payroll_item_id = p_payroll_item_id;

  IF (v_bal.paid_amount + p_amount::numeric(14,2)) > v_bal.net THEN
    RAISE EXCEPTION 'OVERPAYMENT_BLOCKED: Payment (%) exceeds remaining balance (%)',
      p_amount, (v_bal.net - v_bal.paid_amount) USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app.salary_payments (payroll_item_id, amount, paid_on, method, reference, recorded_by, status)
  VALUES (p_payroll_item_id, p_amount::numeric(14,2), p_paid_on, p_method, COALESCE(btrim(p_reference), ''), auth.uid(), 'posted')
  RETURNING * INTO v_pay;

  v_new_paid := v_bal.paid_amount + p_amount::numeric(14,2);
  v_new_status := CASE WHEN v_new_paid >= v_bal.net THEN 'paid' ELSE 'partially_paid' END;
  UPDATE app.payroll_items SET status = v_new_status WHERE id = p_payroll_item_id;

  v_result := jsonb_build_object(
    'payment_id', v_pay.id,
    'item_status', v_new_status,
    'paid_amount', v_new_paid::text,
    'outstanding', (v_bal.net - v_new_paid)::text
  );

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    INSERT INTO private.idempotency (key, scope, actor_id, result)
    VALUES ('record_payment:' || p_idempotency_key, 'record_payment', auth.uid(), v_result)
    ON CONFLICT (key) DO NOTHING;
  END IF;

  PERFORM private.write_audit(
    'payment.recorded',
    'payment',
    v_pay.id::text,
    NULL,
    v_result,
    NULLIF(btrim(COALESCE(p_reference, '')), '')
  );

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION api.record_payments_bulk(
  p_rows jsonb,
  p_paid_on date,
  p_method text,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row jsonb;
  v_count int := 0;
BEGIN
  IF NOT private.has_perm('payment.record') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payment.record permission' USING ERRCODE = 'P0001';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    PERFORM api.record_payment(
      (v_row ->> 'payroll_item_id')::uuid,
      (v_row ->> 'amount')::numeric,
      p_paid_on,
      p_method,
      COALESCE(v_row ->> 'reference', ''),
      CASE WHEN p_idempotency_key IS NOT NULL THEN p_idempotency_key || ':' || v_count::text ELSE NULL END
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('recorded_count', v_count);
END;
$$;

CREATE OR REPLACE FUNCTION api.reverse_payment(p_payment_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.salary_payments%ROWTYPE;
  v_rev app.salary_payments%ROWTYPE;
  v_bal record;
  v_next_status text;
BEGIN
  IF NOT private.has_perm('payment.record') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payment.record permission' USING ERRCODE = 'P0001';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required to reverse a payment' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.salary_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND OR v_old.status <> 'posted' THEN
    RAISE EXCEPTION 'INVALID_STATE: Only posted payments can be reversed' USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.salary_payments SET status = 'reversed' WHERE id = p_payment_id;
  INSERT INTO app.salary_payments (
    payroll_item_id, amount, paid_on, method, reference, recorded_by, status, reverses_id, reason
  ) VALUES (
    v_old.payroll_item_id, v_old.amount, v_old.paid_on, v_old.method, v_old.reference,
    auth.uid(), 'reversed', v_old.id, btrim(p_reason)
  )
  RETURNING * INTO v_rev;

  SELECT net, paid_amount INTO v_bal FROM app.payroll_item_balance WHERE payroll_item_id = v_old.payroll_item_id;
  v_next_status := CASE
    WHEN v_bal.paid_amount <= 0 THEN 'finalized'
    WHEN v_bal.paid_amount >= v_bal.net THEN 'paid'
    ELSE 'partially_paid'
  END;
  UPDATE app.payroll_items SET status = v_next_status WHERE id = v_old.payroll_item_id;

  PERFORM private.write_audit(
    'payment.reversed',
    'payment',
    v_old.id::text,
    jsonb_build_object('amount', v_old.amount::text, 'status', 'posted'),
    jsonb_build_object('reversal_id', v_rev.id, 'item_status', v_next_status),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('reversal_id', v_rev.id, 'item_status', v_next_status);
END;
$$;

REVOKE ALL ON FUNCTION api.list_payroll_periods() FROM PUBLIC;
REVOKE ALL ON FUNCTION api.create_payroll_period(date, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.preflight_check(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.generate_draft(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.mark_reviewed(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.finalize_payroll(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.reopen_payroll(uuid, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.payroll_register(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.payroll_preview(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.record_payment(uuid, numeric, date, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.record_payments_bulk(jsonb, date, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.reverse_payment(uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION api.list_payroll_periods() TO authenticated;
GRANT EXECUTE ON FUNCTION api.create_payroll_period(date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.preflight_check(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION api.generate_draft(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.mark_reviewed(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION api.finalize_payroll(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.reopen_payroll(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION api.payroll_register(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION api.payroll_preview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION api.record_payment(uuid, numeric, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.record_payments_bulk(jsonb, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.reverse_payment(uuid, text) TO authenticated;
