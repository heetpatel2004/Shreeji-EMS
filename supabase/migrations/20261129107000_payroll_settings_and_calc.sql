-- P5.1 Versioned app_settings & deterministic single-source-of-truth payroll calc engine
-- Requirements: PAY-01, PAY-02, PAY-03, PAY-04, E-28

CREATE TABLE app.app_settings (
  settings_version int PRIMARY KEY,
  business_name text NOT NULL DEFAULT 'Shreeji Enterprise',
  business_timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  rounding_mode text NOT NULL DEFAULT 'half_up' CHECK (rounding_mode IN ('half_up')),
  holiday_work_daily_paid boolean NOT NULL DEFAULT true,
  holiday_work_monthly_extra boolean NOT NULL DEFAULT false,
  half_day_factor numeric(3,2) NOT NULL DEFAULT 0.50,
  advance_cap_pct numeric(5,2) NOT NULL DEFAULT 100.00,
  attendance_backfill_days int NOT NULL DEFAULT 31,
  mfa_required_for_privileged boolean NOT NULL DEFAULT true,
  use_departments boolean NOT NULL DEFAULT false,
  reason text NOT NULL DEFAULT 'Initial settings',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);

INSERT INTO app.app_settings (settings_version, reason) VALUES (1, 'Initial default policy (D-01..D-14)');

ALTER TABLE app.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.app_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.app_settings FROM PUBLIC, anon, authenticated;

CREATE POLICY app_settings_select_active ON app.app_settings
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM app.profiles p WHERE p.id = auth.uid() AND p.is_active = true));

CREATE OR REPLACE FUNCTION api.get_settings()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cur app.app_settings%ROWTYPE;
  v_history jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.profiles p WHERE p.id = auth.uid() AND p.is_active = true) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Active user required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_cur FROM app.app_settings ORDER BY settings_version DESC LIMIT 1;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'settings_version', s.settings_version,
      'reason', s.reason,
      'created_at', s.created_at
    ) ORDER BY s.settings_version DESC
  ), '[]'::jsonb)
  INTO v_history
  FROM (SELECT settings_version, reason, created_at FROM app.app_settings ORDER BY settings_version DESC LIMIT 20) s;

  RETURN jsonb_build_object(
    'current', to_jsonb(v_cur),
    'history', v_history
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.update_settings(p_patch jsonb, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.app_settings%ROWTYPE;
  v_new app.app_settings%ROWTYPE;
  v_next_ver int;
BEGIN
  IF NOT private.has_perm('settings.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing settings.manage permission' USING ERRCODE = 'P0001';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required for settings updates' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.app_settings ORDER BY settings_version DESC LIMIT 1 FOR UPDATE;
  v_next_ver := v_old.settings_version + 1;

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
  ) VALUES (
    v_next_ver,
    COALESCE(NULLIF(btrim(p_patch ->> 'business_name'), ''), v_old.business_name),
    COALESCE(NULLIF(btrim(p_patch ->> 'business_timezone'), ''), v_old.business_timezone),
    v_old.rounding_mode,
    COALESCE((p_patch ->> 'holiday_work_daily_paid')::boolean, v_old.holiday_work_daily_paid),
    COALESCE((p_patch ->> 'holiday_work_monthly_extra')::boolean, v_old.holiday_work_monthly_extra),
    COALESCE((p_patch ->> 'half_day_factor')::numeric(3,2), v_old.half_day_factor),
    COALESCE((p_patch ->> 'advance_cap_pct')::numeric(5,2), v_old.advance_cap_pct),
    COALESCE((p_patch ->> 'attendance_backfill_days')::int, v_old.attendance_backfill_days),
    COALESCE((p_patch ->> 'mfa_required_for_privileged')::boolean, v_old.mfa_required_for_privileged),
    COALESCE((p_patch ->> 'use_departments')::boolean, v_old.use_departments),
    btrim(p_reason),
    auth.uid()
  )
  RETURNING * INTO v_new;

  PERFORM private.write_audit(
    'settings.updated',
    'settings',
    v_next_ver::text,
    to_jsonb(v_old),
    to_jsonb(v_new),
    btrim(p_reason)
  );

  RETURN to_jsonb(v_new);
END;
$$;

REVOKE ALL ON FUNCTION api.get_settings() FROM PUBLIC;
REVOKE ALL ON FUNCTION api.update_settings(jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.get_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION api.update_settings(jsonb, text) TO authenticated;

-- ============================================================================
-- Pure, deterministic STABLE calculation functions (TRD §7)
-- ============================================================================

-- Exact half-up rounding for numeric values (Postgres round() uses half-away-from-zero for numeric,
-- which equals half-up for non-negative monetary totals; this helper guarantees half-up explicitly).
CREATE OR REPLACE FUNCTION private.round_half_up(p_val numeric, p_scale int DEFAULT 2)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_val >= 0 THEN round(p_val, p_scale)
    ELSE -round(-p_val, p_scale)
  END;
$$;

CREATE OR REPLACE FUNCTION private.scheduled_days(
  p_start date,
  p_end date,
  p_calendar_version int DEFAULT NULL
)
RETURNS SETOF date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT d::date
  FROM generate_series(p_start, p_end, INTERVAL '1 day') AS d
  WHERE private.is_scheduled_day(d::date, p_calendar_version);
$$;

CREATE OR REPLACE FUNCTION private.attendance_factors(
  p_employee_id uuid,
  p_start date,
  p_end date
)
RETURNS TABLE(
  work_date date,
  factor numeric(3,2),
  status text,
  on_off_day boolean,
  is_missing boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    d::date AS work_date,
    COALESCE(a.day_factor, 0.00::numeric(3,2)) AS factor,
    COALESCE(a.status, 'unmarked') AS status,
    COALESCE(a.on_off_day, NOT private.is_scheduled_day(d::date, NULL)) AS on_off_day,
    (a.id IS NULL) AS is_missing
  FROM app.employees e
  CROSS JOIN LATERAL generate_series(
    GREATEST(p_start, e.joining_date),
    LEAST(p_end, COALESCE(e.exit_date, p_end)),
    INTERVAL '1 day'
  ) AS d
  LEFT JOIN app.attendance a
    ON a.employee_id = e.id AND a.work_date = d::date
  WHERE e.id = p_employee_id
    AND e.joining_date <= p_end
    AND (e.exit_date IS NULL OR e.exit_date >= p_start)
  ORDER BY d::date;
$$;

CREATE OR REPLACE FUNCTION private.calc_employee_payroll(
  p_employee_id uuid,
  p_start date,
  p_end date,
  p_calendar_version int DEFAULT NULL,
  p_planned_recovery numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp app.employees%ROWTYPE;
  v_scheduled_count int := 0;
  v_unmarked_scheduled int := 0;
  v_payable_days numeric(10,2) := 0.00;
  v_gross_raw numeric := 0;
  v_gross numeric(14,2) := 0.00;
  v_outstanding numeric(14,2) := 0.00;
  v_installment numeric(14,2);
  v_planned numeric(14,2);
  v_recovery numeric(14,2) := 0.00;
  v_net numeric(14,2) := 0.00;
  v_warnings text[] := ARRAY[]::text[];
  v_blocking text[] := ARRAY[]::text[];
  v_segments jsonb := '[]'::jsonb;
  v_days jsonb := '[]'::jsonb;
  v_seg record;
  v_seg_payable numeric(10,2);
  v_seg_gross numeric;
  v_primary_cat text := 'monthly';
  v_missing_rate_days int := 0;
BEGIN
  SELECT * INTO v_emp FROM app.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee % not found', p_employee_id USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*)::int INTO v_scheduled_count
  FROM private.scheduled_days(p_start, p_end, p_calendar_version);

  IF v_scheduled_count <= 0 THEN
    v_blocking := array_append(v_blocking, 'Zero scheduled working days in period');
  END IF;

  -- Check unmarked scheduled days inside employee employment window
  SELECT COUNT(*)::int INTO v_unmarked_scheduled
  FROM private.attendance_factors(p_employee_id, p_start, p_end) af
  WHERE private.is_scheduled_day(af.work_date, p_calendar_version)
    AND af.is_missing = true;

  IF v_unmarked_scheduled > 0 THEN
    v_blocking := array_append(v_blocking, v_unmarked_scheduled::text || ' unmarked scheduled day(s)');
  END IF;

  -- Check for any day inside employment without a compensation segment
  SELECT COUNT(*)::int INTO v_missing_rate_days
  FROM private.attendance_factors(p_employee_id, p_start, p_end) af
  WHERE NOT EXISTS (
    SELECT 1 FROM app.employee_compensation c
    WHERE c.employee_id = p_employee_id
      AND af.work_date >= c.effective_from
      AND (c.effective_to IS NULL OR af.work_date <= c.effective_to)
  );

  IF v_missing_rate_days > 0 THEN
    v_blocking := array_append(v_blocking, v_missing_rate_days::text || ' day(s) missing compensation rate');
  END IF;

  -- Iterate over compensation segments overlapping [p_start, p_end] within employment bounds
  FOR v_seg IN
    SELECT
      c.id,
      c.category,
      c.monthly_salary,
      c.daily_rate,
      GREATEST(p_start, v_emp.joining_date, c.effective_from) AS seg_start,
      LEAST(p_end, COALESCE(v_emp.exit_date, p_end), COALESCE(c.effective_to, p_end)) AS seg_end
    FROM app.employee_compensation c
    WHERE c.employee_id = p_employee_id
      AND c.effective_from <= LEAST(p_end, COALESCE(v_emp.exit_date, p_end))
      AND (c.effective_to IS NULL OR c.effective_to >= GREATEST(p_start, v_emp.joining_date))
    ORDER BY c.effective_from ASC
  LOOP
    CONTINUE WHEN v_seg.seg_start > v_seg.seg_end;
    v_primary_cat := v_seg.category;

    IF v_seg.category = 'monthly' THEN
      -- PRD §6: Monthly counts attendance factor on scheduled days inside segment
      SELECT COALESCE(SUM(af.factor), 0.00)::numeric(10,2)
      INTO v_seg_payable
      FROM private.attendance_factors(p_employee_id, v_seg.seg_start, v_seg.seg_end) af
      WHERE private.is_scheduled_day(af.work_date, p_calendar_version);

      v_seg_gross := CASE
        WHEN v_scheduled_count > 0 THEN (v_seg.monthly_salary * v_seg_payable) / v_scheduled_count
        ELSE 0
      END;
    ELSE
      -- PRD §6 & D-04: Daily wage counts attendance factor on ALL days (including confirmed holiday work)
      SELECT COALESCE(SUM(af.factor), 0.00)::numeric(10,2)
      INTO v_seg_payable
      FROM private.attendance_factors(p_employee_id, v_seg.seg_start, v_seg.seg_end) af;

      v_seg_gross := v_seg.daily_rate * v_seg_payable;
    END IF;

    v_payable_days := v_payable_days + v_seg_payable;
    v_gross_raw := v_gross_raw + v_seg_gross;

    v_segments := v_segments || jsonb_build_object(
      'category', v_seg.category,
      'rate', COALESCE(v_seg.monthly_salary, v_seg.daily_rate)::text,
      'seg_start', v_seg.seg_start,
      'seg_end', v_seg.seg_end,
      'payable_days', v_seg_payable::text,
      'segment_gross_exact', round(v_seg_gross, 6)::text
    );
  END LOOP;

  -- Round ONCE at the end of calculation (PRD F11, D-09)
  v_gross := private.round_half_up(v_gross_raw, 2)::numeric(14,2);

  -- Daily breakdown for E-19 drawer
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'work_date', af.work_date,
      'status', af.status,
      'factor', af.factor::text,
      'is_scheduled', private.is_scheduled_day(af.work_date, p_calendar_version),
      'on_off_day', af.on_off_day
    ) ORDER BY af.work_date
  ), '[]'::jsonb)
  INTO v_days
  FROM private.attendance_factors(p_employee_id, p_start, p_end) af;

  -- Recovery calculation (capped at outstanding and gross; never negative net)
  v_outstanding := private.employee_outstanding_advance(p_employee_id);
  SELECT installment_amount INTO v_installment
  FROM app.advance_plans
  WHERE employee_id = p_employee_id AND effective_from <= p_end;

  v_planned := COALESCE(p_planned_recovery, v_installment, v_outstanding);
  v_recovery := LEAST(GREATEST(0.00::numeric(14,2), v_planned), v_outstanding, v_gross)::numeric(14,2);
  v_net := (v_gross - v_recovery)::numeric(14,2);

  IF v_outstanding > v_recovery THEN
    v_warnings := array_append(
      v_warnings,
      'Carry-forward advance balance: ' || (v_outstanding - v_recovery)::text
    );
  END IF;

  RETURN jsonb_build_object(
    'employee_id', p_employee_id,
    'category', v_primary_cat,
    'scheduled_days', v_scheduled_count,
    'payable_days', v_payable_days::text,
    'gross', v_gross::text,
    'outstanding_advance', v_outstanding::text,
    'recovery', v_recovery::text,
    'net', v_net::text,
    'carry_forward', (v_outstanding - v_recovery)::text,
    'warnings', to_jsonb(v_warnings),
    'blocking_issues', to_jsonb(v_blocking),
    'snapshot', jsonb_build_object(
      'period_start', p_start,
      'period_end', p_end,
      'scheduled_days', v_scheduled_count,
      'rounding', 'half_up_2dp_once',
      'segments', v_segments,
      'days', v_days
    )
  );
END;
$$;
