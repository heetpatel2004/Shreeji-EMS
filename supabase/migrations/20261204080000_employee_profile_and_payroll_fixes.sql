-- Forward-only migration: Employee detail tab RPCs (attendance month, payroll history,
-- documents, private details, timeline, advance plan view), editable draft payroll period dates,
-- auto-refresh on mark_reviewed, and enhanced report filtering.

CREATE OR REPLACE FUNCTION api.employee_attendance_month(
  p_employee_id uuid,
  p_month text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp app.employees%ROWTYPE;
  v_start date;
  v_end date;
  v_days jsonb;
  v_present int := 0;
  v_half int := 0;
  v_absent int := 0;
  v_unmarked_sched int := 0;
  v_sched_days int := 0;
  v_payable numeric(8,2) := 0;
BEGIN
  IF NOT (private.has_perm('attendance.read') OR private.has_perm('employees.read')) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.read or attendance.read permission'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_month IS NULL OR p_month !~ '^\d{4}-\d{2}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Month must use YYYY-MM format' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_emp FROM app.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee not found' USING ERRCODE = 'P0001';
  END IF;

  v_start := (p_month || '-01')::date;
  v_end := (v_start + INTERVAL '1 month - 1 day')::date;

  WITH cal AS (
    SELECT
      d::date AS work_date,
      EXTRACT(DOW FROM d)::int AS weekday,
      private.is_scheduled_day(d::date, NULL) AS is_scheduled,
      h.name AS holiday_name,
      (
        d::date >= v_emp.joining_date
        AND (v_emp.exit_date IS NULL OR d::date <= v_emp.exit_date)
      ) AS in_employment,
      a.id AS attendance_id,
      COALESCE(a.status, 'unmarked') AS status,
      COALESCE(a.day_factor, 0.00::numeric(3,2)) AS day_factor,
      COALESCE(a.on_off_day, NOT private.is_scheduled_day(d::date, NULL)) AS on_off_day,
      a.override_reason,
      COALESCE(a.row_version, 0) AS row_version
    FROM generate_series(v_start, v_end, INTERVAL '1 day') AS d
    LEFT JOIN app.calendar_holidays h ON h.holiday_date = d::date
    LEFT JOIN app.attendance a ON a.employee_id = p_employee_id AND a.work_date = d::date
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'work_date', work_date,
        'weekday', weekday,
        'is_scheduled', is_scheduled,
        'holiday_name', holiday_name,
        'in_employment', in_employment,
        'attendance_id', attendance_id,
        'status', status,
        'day_factor', day_factor::text,
        'on_off_day', on_off_day,
        'override_reason', override_reason,
        'row_version', row_version
      ) ORDER BY work_date
    ), '[]'::jsonb),
    COUNT(*) FILTER (WHERE in_employment AND status = 'present')::int,
    COUNT(*) FILTER (WHERE in_employment AND status = 'half_day')::int,
    COUNT(*) FILTER (WHERE in_employment AND status = 'absent')::int,
    COUNT(*) FILTER (WHERE in_employment AND is_scheduled AND attendance_id IS NULL)::int,
    COUNT(*) FILTER (WHERE in_employment AND is_scheduled)::int,
    COALESCE(SUM(CASE WHEN in_employment THEN day_factor ELSE 0.00 END), 0.00)::numeric(8,2)
  INTO v_days, v_present, v_half, v_absent, v_unmarked_sched, v_sched_days, v_payable
  FROM cal;

  RETURN jsonb_build_object(
    'employee_id', p_employee_id,
    'month', p_month,
    'period_start', v_start,
    'period_end', v_end,
    'summary', jsonb_build_object(
      'present_count', v_present,
      'half_day_count', v_half,
      'absent_count', v_absent,
      'unmarked_scheduled_count', v_unmarked_sched,
      'scheduled_days', v_sched_days,
      'payable_days', v_payable::text
    ),
    'days', v_days
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.employee_advance_plan(p_employee_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_plan app.advance_plans%ROWTYPE;
BEGIN
  IF NOT private.has_perm('advances.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing advances.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_plan FROM app.advance_plans WHERE employee_id = p_employee_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', v_plan.id,
    'employee_id', v_plan.employee_id,
    'installment_amount', v_plan.installment_amount::text,
    'effective_from', v_plan.effective_from,
    'reason', v_plan.reason,
    'updated_at', v_plan.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.employee_payroll_history(p_employee_id uuid)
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
  IF NOT (private.has_perm('payroll.read') AND private.has_perm('employees.read')) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Requires payroll.read and employees.read'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'payroll_item_id', pi.id,
      'period_id', pp.id,
      'period_label', pp.label,
      'period_start', pp.period_start,
      'period_end', pp.period_end,
      'period_status', pp.status,
      'item_status', pi.status,
      'current_revision', pi.current_revision,
      'category', r.category,
      'scheduled_days', r.scheduled_days,
      'payable_days', r.payable_days::text,
      'gross', CASE WHEN v_can_salary THEN r.gross::text ELSE NULL END,
      'recovery', CASE WHEN v_can_salary THEN r.recovery::text ELSE NULL END,
      'net', CASE WHEN v_can_salary THEN r.net::text ELSE NULL END,
      'paid_amount', CASE WHEN v_can_salary THEN b.paid_amount::text ELSE NULL END,
      'outstanding_amount', CASE WHEN v_can_salary THEN b.outstanding_amount::text ELSE NULL END,
      'finalized_at', r.finalized_at,
      'blocking_issues', r.blocking_issues
    ) ORDER BY pp.period_start DESC
  ), '[]'::jsonb)
  INTO v_rows
  FROM app.payroll_items pi
  JOIN app.payroll_periods pp ON pp.id = pi.period_id
  JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
  JOIN app.payroll_item_balance b ON b.payroll_item_id = pi.id
  WHERE pi.employee_id = p_employee_id;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION api.employee_documents_list(p_employee_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT (private.has_perm('employees.sensitive') OR private.has_perm('employees.read')) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', d.id,
      'employee_id', d.employee_id,
      'doc_type', d.doc_type,
      'storage_path', d.storage_path,
      'created_at', d.created_at
    ) ORDER BY d.created_at DESC
  ), '[]'::jsonb)
  INTO v_rows
  FROM app.employee_documents d
  WHERE d.employee_id = p_employee_id;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION api.add_employee_document(
  p_employee_id uuid,
  p_doc_type text,
  p_storage_path text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc app.employee_documents%ROWTYPE;
BEGIN
  IF NOT private.has_perm('employees.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.write permission' USING ERRCODE = 'P0001';
  END IF;

  IF NULLIF(btrim(COALESCE(p_doc_type, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_storage_path, '')), '') IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: doc_type and storage_path are required' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM app.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee not found' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app.employee_documents (employee_id, doc_type, storage_path, uploaded_by)
  VALUES (p_employee_id, btrim(p_doc_type), btrim(p_storage_path), auth.uid())
  RETURNING * INTO v_doc;

  PERFORM private.write_audit(
    'employee.document_added',
    'employee',
    p_employee_id::text,
    NULL,
    jsonb_build_object('doc_type', v_doc.doc_type, 'storage_path', v_doc.storage_path),
    'Uploaded employee document'
  );

  RETURN jsonb_build_object(
    'id', v_doc.id,
    'doc_type', v_doc.doc_type,
    'storage_path', v_doc.storage_path,
    'created_at', v_doc.created_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.upsert_employee_private(
  p_employee_id uuid,
  p_emergency_contact text DEFAULT '',
  p_bank_ref_masked text DEFAULT '',
  p_id_proof_type text DEFAULT '',
  p_reason text DEFAULT 'Updated sensitive profile info'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row app.employee_private%ROWTYPE;
BEGIN
  IF NOT private.has_perm('employees.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.write permission' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM app.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee not found' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app.employee_private (
    employee_id, emergency_contact, bank_ref_masked, id_proof_type
  )
  VALUES (
    p_employee_id,
    btrim(COALESCE(p_emergency_contact, '')),
    btrim(COALESCE(p_bank_ref_masked, '')),
    btrim(COALESCE(p_id_proof_type, ''))
  )
  ON CONFLICT (employee_id) DO UPDATE SET
    emergency_contact = EXCLUDED.emergency_contact,
    bank_ref_masked = EXCLUDED.bank_ref_masked,
    id_proof_type = EXCLUDED.id_proof_type
  RETURNING * INTO v_row;

  PERFORM private.write_audit(
    'employee.private_updated',
    'employee',
    p_employee_id::text,
    NULL,
    jsonb_build_object('id_proof_type', v_row.id_proof_type, 'has_emergency_contact', v_row.emergency_contact <> ''),
    COALESCE(NULLIF(btrim(p_reason), ''), 'Updated sensitive profile info')
  );

  RETURN jsonb_build_object(
    'emergency_contact', v_row.emergency_contact,
    'bank_ref_masked', v_row.bank_ref_masked,
    'id_proof_type', v_row.id_proof_type
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.employee_timeline(p_employee_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp app.employees%ROWTYPE;
  v_can_salary boolean := private.has_perm('salary.view');
  v_can_att boolean := private.has_perm('attendance.read');
  v_can_adv boolean := private.has_perm('advances.read');
  v_can_pay boolean := private.has_perm('payroll.read');
  v_events jsonb;
BEGIN
  IF NOT private.has_perm('employees.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing employees.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_emp FROM app.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Employee not found' USING ERRCODE = 'P0001';
  END IF;

  WITH feed AS (
    SELECT
      e.created_at AS occurred_at,
      'employee.onboarded' AS kind,
      'Joined ' || COALESCE(NULLIF(e.village, ''), 'company') || ' (effective ' || e.joining_date::text || ')' AS summary,
      NULL::text AS detail
    FROM app.employees e
    WHERE e.id = p_employee_id

    UNION ALL

    SELECT
      c.created_at AS occurred_at,
      'compensation.set' AS kind,
      'Pay rate set (' || c.category || ', from ' || c.effective_from::text || ')' AS summary,
      CASE
        WHEN v_can_salary THEN 'Rate: INR ' || COALESCE(c.monthly_salary, c.daily_rate)::text || ' — ' || COALESCE(NULLIF(c.reason, ''), 'Initial')
        ELSE c.reason
      END AS detail
    FROM app.employee_compensation c
    WHERE c.employee_id = p_employee_id

    UNION ALL

    SELECT
      a.updated_at AS occurred_at,
      'attendance.marked' AS kind,
      'Attendance ' || replace(a.status, '_', ' ') || ' on ' || a.work_date::text AS summary,
      a.override_reason AS detail
    FROM app.attendance a
    WHERE v_can_att AND a.employee_id = p_employee_id

    UNION ALL

    SELECT
      adv.updated_at AS occurred_at,
      'advance.' || adv.status AS kind,
      'Advance ' || adv.reference || ' (' || adv.status || ')' AS summary,
      CASE
        WHEN v_can_salary OR v_can_adv THEN 'Amount: INR ' || adv.amount::text
        ELSE NULL
      END AS detail
    FROM app.advances adv
    WHERE v_can_adv AND adv.employee_id = p_employee_id

    UNION ALL

    SELECT
      pi.updated_at AS occurred_at,
      'payroll.' || pi.status AS kind,
      'Payroll ' || pp.label || ' (' || replace(pi.status, '_', ' ') || ')' AS summary,
      CASE
        WHEN v_can_salary THEN 'Net: INR ' || r.net::text || ' (' || r.payable_days::text || ' days)'
        ELSE r.payable_days::text || ' payable days'
      END AS detail
    FROM app.payroll_items pi
    JOIN app.payroll_periods pp ON pp.id = pi.period_id
    JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
    WHERE v_can_pay AND pi.employee_id = p_employee_id

    UNION ALL

    SELECT
      d.created_at AS occurred_at,
      'document.uploaded' AS kind,
      'Uploaded document: ' || d.doc_type AS summary,
      NULL::text AS detail
    FROM app.employee_documents d
    WHERE d.employee_id = p_employee_id
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'occurred_at', occurred_at,
      'kind', kind,
      'summary', summary,
      'detail', detail
    ) ORDER BY occurred_at DESC
  ), '[]'::jsonb)
  INTO v_events
  FROM (SELECT * FROM feed ORDER BY occurred_at DESC LIMIT 100) t;

  RETURN v_events;
END;
$$;

-- Allow updating dates/label on un-finalized payroll periods so draft periods with future end dates
-- can be adjusted without hitting non-overlap errors.
CREATE OR REPLACE FUNCTION api.update_payroll_period(
  p_period_id uuid,
  p_start date,
  p_end date,
  p_label text,
  p_expected_version int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.payroll_periods%ROWTYPE;
  v_new app.payroll_periods%ROWTYPE;
BEGIN
  IF NOT private.has_perm('payroll.prepare') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.prepare permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR NULLIF(btrim(COALESCE(p_label, '')), '') IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid label and date range required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.payroll_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll period not found' USING ERRCODE = 'P0001';
  END IF;
  IF v_old.status IN ('finalized', 'closed') THEN
    RAISE EXCEPTION 'PERIOD_LOCKED: Finalized payroll periods cannot be edited' USING ERRCODE = 'P0001';
  END IF;
  IF v_old.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: Payroll period modified concurrently' USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.payroll_periods
  SET
    period_start = p_start,
    period_end = p_end,
    label = btrim(p_label),
    status = CASE WHEN v_old.status = 'reviewed' THEN 'draft' ELSE v_old.status END
  WHERE id = p_period_id
  RETURNING * INTO v_new;

  IF v_old.status = 'reviewed' THEN
    UPDATE app.payroll_items SET status = 'draft' WHERE period_id = p_period_id AND status = 'reviewed';
  END IF;

  PERFORM private.write_audit(
    'payroll.period_updated',
    'payroll_period',
    p_period_id::text,
    jsonb_build_object('label', v_old.label, 'period_start', v_old.period_start, 'period_end', v_old.period_end),
    jsonb_build_object('label', v_new.label, 'period_start', v_new.period_start, 'period_end', v_new.period_end),
    'Updated draft payroll period dates'
  );

  RETURN to_jsonb(v_new);
END;
$$;

-- Refresh unfinalized draft calculations cleanly during mark_reviewed so fixing attendance
-- immediately unlocks review/finalization without stale blocking flags.
CREATE OR REPLACE FUNCTION api.mark_reviewed(p_period_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period app.payroll_periods%ROWTYPE;
  v_blocking int;
  v_item_count int;
BEGIN
  IF NOT private.has_perm('payroll.prepare') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing payroll.prepare permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_period FROM app.payroll_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Payroll period not found' USING ERRCODE = 'P0001';
  END IF;
  IF v_period.status NOT IN ('open', 'draft') THEN
    RAISE EXCEPTION 'INVALID_STATE: Only open or draft periods can be marked reviewed' USING ERRCODE = 'P0001';
  END IF;

  -- Recompute current unfinalized draft from latest attendance/rates/calendar
  PERFORM api.generate_draft(p_period_id, NULL);

  SELECT COUNT(*)::int INTO v_item_count FROM app.payroll_items WHERE period_id = p_period_id;
  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: No eligible employees found in this period' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*) INTO v_blocking
  FROM app.payroll_items pi
  JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
  WHERE pi.period_id = p_period_id
    AND jsonb_array_length(r.blocking_issues) > 0;

  IF v_blocking > 0 THEN
    RAISE EXCEPTION 'BLOCKING_ISSUES: % employee(s) have blocking issues (unmarked attendance or missing rates)', v_blocking
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.payroll_items SET status = 'reviewed' WHERE period_id = p_period_id AND status = 'draft';
  UPDATE app.payroll_periods SET status = 'reviewed' WHERE id = p_period_id;

  PERFORM private.write_audit(
    'payroll.marked_reviewed',
    'payroll_period',
    p_period_id::text,
    jsonb_build_object('status', v_period.status),
    jsonb_build_object('status', 'reviewed'),
    'Marked payroll period reviewed'
  );

  RETURN jsonb_build_object('period_id', p_period_id, 'status', 'reviewed');
END;
$$;

-- Apply q/date filters consistently across all report types in report_run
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
  v_att jsonb;
BEGIN
  IF p_report = 'attendance_consolidated' THEN
    v_att := api.attendance_summary(v_start, v_end, 'employee', v_cat);
    IF v_q IS NOT NULL THEN
      SELECT COALESCE(jsonb_agg(r), '[]'::jsonb)
      INTO v_rows
      FROM jsonb_array_elements(v_att -> 'rows') r
      WHERE (r ->> 'full_name') ILIKE '%' || v_q || '%'
         OR (r ->> 'employee_code') ILIKE '%' || v_q || '%';
      RETURN jsonb_build_object(
        'report', p_report,
        'generated_at_ist', to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS'),
        'rows', v_rows,
        'totals', v_att -> 'totals'
      );
    END IF;
    RETURN v_att;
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
        AND pp.period_end >= v_start
        AND pp.period_start <= v_end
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
      JOIN app.payroll_periods pp ON pp.id = pi.period_id
      JOIN app.payroll_item_revisions r ON r.payroll_item_id = pi.id AND r.is_current = true
      WHERE (v_cat IS NULL OR r.category = v_cat)
        AND pp.period_end >= v_start
        AND pp.period_start <= v_end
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
        AND (v_q IS NULL OR e.full_name ILIKE '%' || v_q || '%' OR e.employee_code ILIKE '%' || v_q || '%')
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

REVOKE ALL ON FUNCTION api.employee_attendance_month(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.employee_advance_plan(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.employee_payroll_history(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.employee_documents_list(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.add_employee_document(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.upsert_employee_private(uuid, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.employee_timeline(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.update_payroll_period(uuid, date, date, text, int) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION api.employee_attendance_month(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.employee_advance_plan(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION api.employee_payroll_history(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION api.employee_documents_list(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION api.add_employee_document(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.upsert_employee_private(uuid, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.employee_timeline(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION api.update_payroll_period(uuid, date, date, text, int) TO authenticated;
