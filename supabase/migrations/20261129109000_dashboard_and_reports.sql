-- P6.1, P6.2, P6.3 Dashboard summary, reporting engine, filter presets, and export jobs
-- Requirements: DASH-01, DASH-02, DASH-03, REP-01, REP-02, REP-03, REP-04, E-10, E-24, E-25

CREATE TABLE app.report_presets (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  report_key text NOT NULL,
  name text NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, report_key, name)
);

CREATE TABLE app.export_jobs (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  requested_by uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  report text NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed')),
  storage_path text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('exports', 'exports', false, 20971520, ARRAY['text/csv', 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
ON CONFLICT (id) DO NOTHING;

ALTER TABLE app.report_presets ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.report_presets FORCE ROW LEVEL SECURITY;
ALTER TABLE app.export_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.export_jobs FORCE ROW LEVEL SECURITY;

REVOKE ALL ON app.report_presets, app.export_jobs FROM PUBLIC, anon, authenticated;

CREATE POLICY report_presets_own ON app.report_presets
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY export_jobs_own ON app.export_jobs
  FOR SELECT TO authenticated USING (requested_by = auth.uid() AND private.has_perm('export.run'));

CREATE OR REPLACE FUNCTION api.dashboard_summary(
  p_start date DEFAULT NULL,
  p_end date DEFAULT NULL,
  p_category text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_start date := COALESCE(p_start, date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date)::date);
  v_end date := COALESCE(p_end, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_cat text := NULLIF(btrim(COALESCE(p_category, '')), '');
  v_can_salary boolean := private.has_perm('salary.view');
  v_active_monthly int := 0;
  v_active_daily int := 0;
  v_present_today int := 0;
  v_half_today int := 0;
  v_absent_today int := 0;
  v_unmarked_today int := 0;
  v_est_payroll numeric(14,2) := 0;
  v_outstanding_advances numeric(14,2) := 0;
  v_unpaid_finalized numeric(14,2) := 0;
  v_pending_advances int := 0;
  v_pending_payroll int := 0;
  v_upcoming_holidays jsonb := '[]'::jsonb;
  v_inbox jsonb := '[]'::jsonb;
  v_emp record;
  v_calc jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.profiles p WHERE p.id = auth.uid() AND p.is_active = true) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Active user required' USING ERRCODE = 'P0001';
  END IF;

  -- Active employees by category
  SELECT
    COUNT(*) FILTER (WHERE comp.category = 'monthly')::int,
    COUNT(*) FILTER (WHERE comp.category = 'daily')::int
  INTO v_active_monthly, v_active_daily
  FROM app.employees e
  LEFT JOIN LATERAL (
    SELECT c.category FROM app.employee_compensation c
    WHERE c.employee_id = e.id AND c.effective_to IS NULL
    ORDER BY c.effective_from DESC LIMIT 1
  ) comp ON true
  WHERE e.status = 'active'
    AND (v_cat IS NULL OR comp.category = v_cat);

  -- Today's attendance breakdown
  SELECT
    COUNT(*) FILTER (WHERE a.status = 'present')::int,
    COUNT(*) FILTER (WHERE a.status = 'half_day')::int,
    COUNT(*) FILTER (WHERE a.status = 'absent')::int,
    COUNT(*) FILTER (WHERE a.id IS NULL)::int
  INTO v_present_today, v_half_today, v_absent_today, v_unmarked_today
  FROM app.employees e
  LEFT JOIN LATERAL (
    SELECT c.category FROM app.employee_compensation c
    WHERE c.employee_id = e.id AND c.effective_to IS NULL
    ORDER BY c.effective_from DESC LIMIT 1
  ) comp ON true
  LEFT JOIN app.attendance a ON a.employee_id = e.id AND a.work_date = v_today
  WHERE e.status = 'active'
    AND e.joining_date <= v_today
    AND (v_cat IS NULL OR comp.category = v_cat);

  -- Estimated payroll using the single calc_employee_payroll function (DASH-03)
  IF v_can_salary THEN
    FOR v_emp IN
      SELECT e.id
      FROM app.employees e
      LEFT JOIN LATERAL (
        SELECT c.category FROM app.employee_compensation c
        WHERE c.employee_id = e.id AND c.effective_to IS NULL
        ORDER BY c.effective_from DESC LIMIT 1
      ) comp ON true
      WHERE e.joining_date <= v_end
        AND (e.exit_date IS NULL OR e.exit_date >= v_start)
        AND e.status <> 'inactive'
        AND (v_cat IS NULL OR comp.category = v_cat)
    LOOP
      v_calc := private.calc_employee_payroll(v_emp.id, v_start, v_end, NULL, NULL);
      v_est_payroll := v_est_payroll + (v_calc ->> 'gross')::numeric(14,2);
    END LOOP;

    SELECT COALESCE(SUM(private.advance_outstanding(a.id)), 0.00)::numeric(14,2)
    INTO v_outstanding_advances
    FROM app.advances a
    WHERE a.status = 'disbursed';

    SELECT COALESCE(SUM(b.outstanding_amount), 0.00)::numeric(14,2)
    INTO v_unpaid_finalized
    FROM app.payroll_item_balance b
    JOIN app.payroll_items pi ON pi.id = b.payroll_item_id
    WHERE pi.status IN ('finalized', 'partially_paid');
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('holiday_date', h.holiday_date, 'name', h.name, 'kind', h.kind)
    ORDER BY h.holiday_date
  ), '[]'::jsonb)
  INTO v_upcoming_holidays
  FROM app.calendar_holidays h
  WHERE h.holiday_date >= v_today
    AND h.holiday_date <= v_today + 30;

  -- Action Inbox (E-10)
  IF v_unmarked_today > 0 AND private.is_scheduled_day(v_today, NULL) THEN
    v_inbox := v_inbox || jsonb_build_object(
      'priority', 1,
      'type', 'missing_attendance',
      'title', 'Attendance for ' || v_today::text || ': ' || v_unmarked_today::text || ' unmarked',
      'link', '/attendance/daily?date=' || v_today::text
    );
  END IF;

  SELECT COUNT(*)::int INTO v_pending_advances FROM app.advances WHERE status IN ('requested', 'approved');
  IF v_pending_advances > 0 THEN
    v_inbox := v_inbox || jsonb_build_object(
      'priority', 2,
      'type', 'pending_advances',
      'title', v_pending_advances::text || ' advance(s) awaiting approval or disbursement',
      'link', '/advances'
    );
  END IF;

  SELECT COUNT(*)::int INTO v_pending_payroll FROM app.payroll_periods WHERE status IN ('draft', 'reviewed');
  IF v_pending_payroll > 0 THEN
    v_inbox := v_inbox || jsonb_build_object(
      'priority', 3,
      'type', 'pending_payroll',
      'title', v_pending_payroll::text || ' payroll period(s) awaiting finalization',
      'link', '/payroll'
    );
  END IF;

  RETURN jsonb_build_object(
    'as_of_ist', to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI'),
    'period_start', v_start,
    'period_end', v_end,
    'is_estimate', true,
    'active_employees', jsonb_build_object(
      'monthly', v_active_monthly,
      'daily', v_active_daily,
      'total', v_active_monthly + v_active_daily
    ),
    'today_attendance', jsonb_build_object(
      'present', v_present_today,
      'half_day', v_half_today,
      'absent', v_absent_today,
      'unmarked', v_unmarked_today,
      'completion_pct', CASE
        WHEN (v_present_today + v_half_today + v_absent_today + v_unmarked_today) > 0
        THEN round(((v_present_today + v_half_today + v_absent_today)::numeric * 100) / (v_present_today + v_half_today + v_absent_today + v_unmarked_today), 1)
        ELSE 100
      END
    ),
    'estimated_payroll', CASE WHEN v_can_salary THEN v_est_payroll::text ELSE NULL END,
    'outstanding_advances', CASE WHEN v_can_salary THEN v_outstanding_advances::text ELSE NULL END,
    'unpaid_finalized_payroll', CASE WHEN v_can_salary THEN v_unpaid_finalized::text ELSE NULL END,
    'upcoming_holidays', v_upcoming_holidays,
    'action_inbox', v_inbox
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.report_run(
  p_report text,
  p_filters jsonb DEFAULT '{}'::jsonb,
  p_page int DEFAULT 1,
  p_page_size int DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_start date := COALESCE(NULLIF(p_filters ->> 'date_from', '')::date, date_trunc('month', v_today)::date);
  v_end date := COALESCE(NULLIF(p_filters ->> 'date_to', '')::date, v_today);
  v_cat text := NULLIF(btrim(COALESCE(p_filters ->> 'category', '')), '');
  v_q text := NULLIF(btrim(COALESCE(p_filters ->> 'q', '')), '');
  v_can_salary boolean := private.has_perm('salary.view');
  v_rows jsonb := '[]'::jsonb;
  v_totals jsonb := '{}'::jsonb;
BEGIN
  IF p_report = 'attendance_consolidated' THEN
    RETURN api.attendance_summary(v_start, v_end, 'employee', v_cat);
  END IF;

  IF p_report = 'advance_ledger' THEN
    RETURN api.advance_ledger(p_filters, p_page, p_page_size);
  END IF;

  IF p_report IN ('payroll_register', 'unpaid_salary', 'payroll_cost_by_category') THEN
    IF NOT private.has_perm('payroll.read') OR NOT v_can_salary THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Requires payroll.read and salary.view' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_report = 'payroll_register' OR p_report = 'unpaid_salary' THEN
    WITH base AS (
      SELECT
        pp.label AS period_label,
        e.employee_code,
        e.full_name,
        r.category,
        r.payable_days,
        r.gross,
        r.recovery,
        r.net,
        b.paid_amount,
        b.outstanding_amount,
        pi.status
      FROM app.payroll_items pi
      JOIN app.payroll_periods pp ON pp.id = pi.period_id
      JOIN app.employees e ON e.id = pi.employee_id
      JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
      JOIN app.payroll_item_balance b ON b.payroll_item_id = pi.id
      WHERE (v_cat IS NULL OR r.category = v_cat)
        AND (v_q IS NULL OR e.full_name ILIKE '%' || v_q || '%' OR e.employee_code ILIKE '%' || v_q || '%')
        AND (p_report <> 'unpaid_salary' OR (pi.status IN ('finalized', 'partially_paid') AND b.outstanding_amount > 0))
    )
    SELECT
      COALESCE(jsonb_agg(to_jsonb(base) ORDER BY period_label DESC, employee_code), '[]'::jsonb),
      jsonb_build_object(
        'gross', COALESCE(SUM(gross), 0.00)::text,
        'recovery', COALESCE(SUM(recovery), 0.00)::text,
        'net', COALESCE(SUM(net), 0.00)::text,
        'paid_amount', COALESCE(SUM(paid_amount), 0.00)::text,
        'outstanding_amount', COALESCE(SUM(outstanding_amount), 0.00)::text
      )
    INTO v_rows, v_totals
    FROM base;
  ELSIF p_report = 'payroll_cost_by_category' THEN
    WITH cats AS (
      SELECT
        r.category,
        COUNT(*)::int AS items_count,
        COALESCE(SUM(r.gross), 0.00)::numeric(14,2) AS gross,
        COALESCE(SUM(r.recovery), 0.00)::numeric(14,2) AS recovery,
        COALESCE(SUM(r.net), 0.00)::numeric(14,2) AS net
      FROM app.payroll_items pi
      JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
      GROUP BY r.category
    )
    SELECT
      COALESCE(jsonb_agg(to_jsonb(cats)), '[]'::jsonb),
      jsonb_build_object(
        'gross', COALESCE(SUM(gross), 0.00)::text,
        'recovery', COALESCE(SUM(recovery), 0.00)::text,
        'net', COALESCE(SUM(net), 0.00)::text
      )
    INTO v_rows, v_totals
    FROM cats;
  ELSIF p_report = 'salary_payments' THEN
    IF NOT private.has_perm('payroll.read') OR NOT v_can_salary THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Requires payroll.read and salary.view' USING ERRCODE = 'P0001';
    END IF;
    WITH pays AS (
      SELECT
        sp.id,
        sp.paid_on,
        e.employee_code,
        e.full_name,
        pp.label AS period_label,
        sp.method,
        sp.reference,
        sp.status,
        sp.amount
      FROM app.salary_payments sp
      JOIN app.payroll_items pi ON pi.id = sp.payroll_item_id
      JOIN app.payroll_periods pp ON pp.id = pi.period_id
      JOIN app.employees e ON e.id = pi.employee_id
      WHERE sp.paid_on BETWEEN v_start AND v_end
    )
    SELECT
      COALESCE(jsonb_agg(to_jsonb(pays) ORDER BY paid_on DESC), '[]'::jsonb),
      jsonb_build_object('amount', COALESCE(SUM(CASE WHEN status = 'posted' THEN amount ELSE 0 END), 0.00)::text)
    INTO v_rows, v_totals
    FROM pays;
  ELSE
    RAISE EXCEPTION 'VALIDATION_ERROR: Unknown report %', p_report USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object(
    'report', p_report,
    'generated_at_ist', to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS'),
    'rows', v_rows,
    'totals', v_totals
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.save_report_preset(
  p_report_key text,
  p_name text,
  p_filters jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row app.report_presets%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO app.report_presets (user_id, report_key, name, filters)
  VALUES (auth.uid(), p_report_key, btrim(p_name), COALESCE(p_filters, '{}'::jsonb))
  ON CONFLICT (user_id, report_key, name) DO UPDATE SET filters = EXCLUDED.filters
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION api.list_report_presets(p_report_key text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(rp) ORDER BY rp.name), '[]'::jsonb)
  FROM app.report_presets rp
  WHERE rp.user_id = auth.uid() AND rp.report_key = p_report_key;
$$;

REVOKE ALL ON FUNCTION api.dashboard_summary(date, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.report_run(text, jsonb, int, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.save_report_preset(text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.list_report_presets(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION api.dashboard_summary(date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.report_run(text, jsonb, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.save_report_preset(text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION api.list_report_presets(text) TO authenticated;
