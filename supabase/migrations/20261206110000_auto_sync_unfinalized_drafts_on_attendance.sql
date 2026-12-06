-- Keep unfinalized ('draft' / 'reviewed') payroll draft items and revisions synchronized
-- whenever attendance is saved or corrected inside a period's date bounds.

CREATE OR REPLACE FUNCTION private.sync_unfinalized_drafts(
  p_start date,
  p_end date,
  p_employee_ids uuid[] DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_period app.payroll_periods%ROWTYPE;
  v_emp record;
  v_calc jsonb;
  v_item_id uuid;
  v_cur_rev int;
  v_rev_id uuid;
BEGIN
  FOR v_period IN
    SELECT *
    FROM app.payroll_periods
    WHERE status IN ('draft', 'reviewed')
      AND period_start <= p_end
      AND period_end >= p_start
    FOR UPDATE
  LOOP
    -- Only sync periods where a draft has already been generated
    IF NOT EXISTS (SELECT 1 FROM app.payroll_items pi WHERE pi.period_id = v_period.id) THEN
      CONTINUE;
    END IF;

    FOR v_emp IN
      SELECT e.id
      FROM app.employees e
      WHERE e.joining_date <= v_period.period_end
        AND (e.exit_date IS NULL OR e.exit_date >= v_period.period_start)
        AND e.status <> 'inactive'
        AND (p_employee_ids IS NULL OR e.id = ANY(p_employee_ids))
      ORDER BY e.employee_code
    LOOP
      v_calc := private.calc_employee_payroll(
        v_emp.id,
        v_period.period_start,
        v_period.period_end,
        v_period.calendar_version,
        NULL
      );

      INSERT INTO app.payroll_items (period_id, employee_id, current_revision, status)
      VALUES (v_period.id, v_emp.id, 1, 'draft')
      ON CONFLICT (period_id, employee_id) DO UPDATE SET status = 'draft'
      RETURNING id, current_revision INTO v_item_id, v_cur_rev;

      v_rev_id := NULL;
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

      IF v_rev_id IS NOT NULL THEN
        DELETE FROM app.payroll_item_lines WHERE revision_id = v_rev_id;
        INSERT INTO app.payroll_item_lines (revision_id, kind, code, amount)
        VALUES
          (v_rev_id, 'earning', 'GROSS', (v_calc ->> 'gross')::numeric(14,2)),
          (v_rev_id, 'recovery', 'ADVANCE_RECOVERY', (v_calc ->> 'recovery')::numeric(14,2));
      END IF;
    END LOOP;

    -- Attendance edits inside a reviewed (but unfinalized) period return it to draft so it gets re-reviewed
    IF v_period.status = 'reviewed' THEN
      UPDATE app.payroll_periods SET status = 'draft' WHERE id = v_period.id;
    END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION api.save_attendance(
  p_work_date date,
  p_rows jsonb,
  p_confirm_holiday boolean DEFAULT false,
  p_holiday_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_today_ist date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_scheduled boolean := private.is_scheduled_day(p_work_date, NULL);
  v_holiday_label text;
  v_row jsonb;
  v_emp app.employees%ROWTYPE;
  v_existing app.attendance%ROWTYPE;
  v_emp_id uuid;
  v_status text;
  v_expected_version int;
  v_seen uuid[] := ARRAY[]::uuid[];
  v_has_working_on_off boolean := false;
  v_saved int := 0;
BEGIN
  IF NOT private.has_perm('attendance.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing attendance.write permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_work_date > v_today_ist THEN
    RAISE EXCEPTION 'FUTURE_DATE_FORBIDDEN: Cannot mark attendance for future date %', p_work_date
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM private.ensure_period_not_finalized(p_work_date);

  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: rows must be a JSON array' USING ERRCODE = 'P0001';
  END IF;

  -- Pass 1: Validate ALL rows first (all-or-nothing)
  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_emp_id := (v_row ->> 'employee_id')::uuid;
    v_status := v_row ->> 'status';

    IF v_emp_id = ANY(v_seen) THEN
      RAISE EXCEPTION 'DUPLICATE_ROW: Duplicate employee % in payload', v_emp_id USING ERRCODE = 'P0001';
    END IF;
    v_seen := array_append(v_seen, v_emp_id);

    IF v_status NOT IN ('present', 'absent', 'half_day') THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Invalid status % for employee %', v_status, v_emp_id
        USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_emp FROM app.employees WHERE id = v_emp_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Employee % not found', v_emp_id USING ERRCODE = 'P0001';
    END IF;

    IF p_work_date < v_emp.joining_date OR (v_emp.exit_date IS NOT NULL AND p_work_date > v_emp.exit_date) THEN
      RAISE EXCEPTION 'OUTSIDE_EMPLOYMENT: Employee % (%) is not employed on %',
        v_emp.full_name, v_emp.employee_code, p_work_date USING ERRCODE = 'P0001';
    END IF;

    IF v_status IN ('present', 'half_day') THEN
      v_has_working_on_off := true;
    END IF;
  END LOOP;

  -- Holiday / Weekly-off confirmation gate (CAL-02, AT-03)
  IF NOT v_is_scheduled AND v_has_working_on_off THEN
    SELECT COALESCE(
      (SELECT h.name FROM app.calendar_holidays h WHERE h.holiday_date = p_work_date),
      'Weekly Off'
    ) INTO v_holiday_label;

    IF NOT COALESCE(p_confirm_holiday, false) THEN
      RAISE EXCEPTION 'HOLIDAY_CONFIRM_REQUIRED: % is a non-working day (%)', p_work_date, v_holiday_label
        USING ERRCODE = 'P0001';
    END IF;

    IF NOT private.has_perm('attendance.override_holiday') THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Missing attendance.override_holiday permission'
        USING ERRCODE = 'P0001';
    END IF;

    IF p_holiday_reason IS NULL OR btrim(p_holiday_reason) = '' THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Holiday override reason is required' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Pass 2: Concurrency check & upsert
  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_emp_id := (v_row ->> 'employee_id')::uuid;
    v_status := v_row ->> 'status';
    v_expected_version := COALESCE((v_row ->> 'expected_version')::int, 0);

    SELECT * INTO v_existing
    FROM app.attendance
    WHERE employee_id = v_emp_id AND work_date = p_work_date
    FOR UPDATE;

    IF FOUND THEN
      IF v_existing.row_version <> v_expected_version THEN
        RAISE EXCEPTION 'CONFLICT: Attendance for employee % on % was modified concurrently (expected %, actual %)',
          v_emp_id, p_work_date, v_expected_version, v_existing.row_version USING ERRCODE = 'P0001';
      END IF;

      UPDATE app.attendance
      SET
        status = v_status,
        on_off_day = NOT v_is_scheduled,
        override_reason = CASE WHEN NOT v_is_scheduled THEN btrim(COALESCE(p_holiday_reason, '')) ELSE NULL END
      WHERE id = v_existing.id;
    ELSE
      IF v_expected_version <> 0 THEN
        RAISE EXCEPTION 'CONFLICT: Attendance row missing for expected version %', v_expected_version
          USING ERRCODE = 'P0001';
      END IF;

      INSERT INTO app.attendance (employee_id, work_date, status, on_off_day, override_reason)
      VALUES (
        v_emp_id,
        p_work_date,
        v_status,
        NOT v_is_scheduled,
        CASE WHEN NOT v_is_scheduled THEN btrim(COALESCE(p_holiday_reason, '')) ELSE NULL END
      );
    END IF;

    v_saved := v_saved + 1;
  END LOOP;

  PERFORM private.sync_unfinalized_drafts(p_work_date, p_work_date, v_seen);

  PERFORM private.write_audit(
    CASE WHEN NOT v_is_scheduled AND v_has_working_on_off THEN 'attendance.holiday_override' ELSE 'attendance.saved' END,
    'attendance',
    p_work_date::text,
    NULL,
    jsonb_build_object('work_date', p_work_date, 'saved_count', v_saved, 'on_off_day', NOT v_is_scheduled),
    NULLIF(btrim(COALESCE(p_holiday_reason, '')), '')
  );

  RETURN jsonb_build_object('work_date', p_work_date, 'saved_count', v_saved);
END;
$function$;

CREATE OR REPLACE FUNCTION api.correct_attendance(
  p_id uuid,
  p_status text,
  p_reason text,
  p_expected_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_old app.attendance%ROWTYPE;
  v_new app.attendance%ROWTYPE;
BEGIN
  IF NOT private.has_perm('attendance.write') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing attendance.write permission' USING ERRCODE = 'P0001';
  END IF;

  IF p_status NOT IN ('present', 'absent', 'half_day') OR p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid status and reason are required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.attendance WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Attendance record not found' USING ERRCODE = 'P0001';
  END IF;

  PERFORM private.ensure_period_not_finalized(v_old.work_date);

  IF v_old.row_version <> p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: Attendance record modified concurrently (expected %, actual %)',
      p_expected_version, v_old.row_version USING ERRCODE = 'P0001';
  END IF;

  UPDATE app.attendance
  SET status = p_status, override_reason = btrim(p_reason)
  WHERE id = p_id
  RETURNING * INTO v_new;

  PERFORM private.sync_unfinalized_drafts(v_old.work_date, v_old.work_date, ARRAY[v_old.employee_id]);

  PERFORM private.write_audit(
    'attendance.corrected',
    'attendance',
    p_id::text,
    jsonb_build_object('status', v_old.status, 'work_date', v_old.work_date),
    jsonb_build_object('status', v_new.status, 'work_date', v_new.work_date),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('id', v_new.id, 'status', v_new.status, 'row_version', v_new.row_version);
END;
$function$;

-- Backfill-sync any existing draft periods so current draft numbers match latest attendance immediately
DO $$
DECLARE
  v_p record;
BEGIN
  FOR v_p IN
    SELECT period_start, period_end
    FROM app.payroll_periods
    WHERE status = 'draft'
  LOOP
    PERFORM private.sync_unfinalized_drafts(v_p.period_start, v_p.period_end, NULL);
  END LOOP;
END $$;
