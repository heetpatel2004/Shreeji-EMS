-- P3.2 Attendance schema, concurrency-safe save, corrections, and summaries
-- Requirements: ATT-01, ATT-02, ATT-03, ATT-04, ATT-05, CAL-02

CREATE TABLE app.attendance (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES app.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('present', 'absent', 'half_day', 'unmarked')),
  day_factor numeric(3,2) NOT NULL GENERATED ALWAYS AS (
    CASE status
      WHEN 'present' THEN 1.00
      WHEN 'half_day' THEN 0.50
      ELSE 0.00
    END
  ) STORED,
  on_off_day boolean NOT NULL DEFAULT false,
  override_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1,
  CONSTRAINT uq_attendance_emp_date UNIQUE (employee_id, work_date)
);

CREATE INDEX idx_attendance_work_date_emp ON app.attendance (work_date, employee_id);

CREATE TRIGGER trg_attendance_audit_stamps
  BEFORE INSERT OR UPDATE ON app.attendance
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

ALTER TABLE app.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.attendance FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.attendance FROM PUBLIC, anon, authenticated;

CREATE POLICY attendance_select_read ON app.attendance
  FOR SELECT TO authenticated USING (private.has_perm('attendance.read'));

CREATE OR REPLACE FUNCTION api.attendance_grid(
  p_work_date date,
  p_filters jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_category text := NULLIF(btrim(COALESCE(p_filters ->> 'category', '')), '');
  v_q text := NULLIF(btrim(COALESCE(p_filters ->> 'q', '')), '');
  v_is_scheduled boolean := private.is_scheduled_day(p_work_date, NULL);
  v_holiday_name text;
  v_rows jsonb;
BEGIN
  IF NOT private.has_perm('attendance.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing attendance.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT h.name INTO v_holiday_name FROM app.calendar_holidays h WHERE h.holiday_date = p_work_date;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'employee_id', e.id,
      'employee_code', e.employee_code,
      'full_name', e.full_name,
      'category', comp.category,
      'attendance_id', a.id,
      'status', a.status,
      'missing', a.id IS NULL,
      'on_off_day', COALESCE(a.on_off_day, NOT v_is_scheduled),
      'override_reason', a.override_reason,
      'row_version', COALESCE(a.row_version, 0),
      'updated_at', a.updated_at
    ) ORDER BY e.employee_code ASC
  ), '[]'::jsonb)
  INTO v_rows
  FROM app.employees e
  LEFT JOIN LATERAL (
    SELECT c.category
    FROM app.employee_compensation c
    WHERE c.employee_id = e.id
      AND p_work_date >= c.effective_from
      AND (c.effective_to IS NULL OR p_work_date <= c.effective_to)
    ORDER BY c.effective_from DESC
    LIMIT 1
  ) comp ON true
  LEFT JOIN app.attendance a
    ON a.employee_id = e.id AND a.work_date = p_work_date
  WHERE e.joining_date <= p_work_date
    AND (e.exit_date IS NULL OR e.exit_date >= p_work_date)
    AND e.status <> 'inactive'
    AND (v_category IS NULL OR comp.category = v_category)
    AND (v_q IS NULL OR e.full_name ILIKE '%' || v_q || '%' OR e.employee_code ILIKE '%' || v_q || '%');

  RETURN jsonb_build_object(
    'work_date', p_work_date,
    'is_scheduled', v_is_scheduled,
    'holiday_name', COALESCE(v_holiday_name, CASE WHEN NOT v_is_scheduled THEN 'Weekly Off (Thursday)' ELSE NULL END),
    'rows', v_rows
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.save_attendance(
  p_work_date date,
  p_rows jsonb,
  p_confirm_holiday boolean DEFAULT false,
  p_holiday_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

CREATE OR REPLACE FUNCTION api.correct_attendance(
  p_id uuid,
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
$$;

CREATE OR REPLACE FUNCTION api.attendance_summary(
  p_start date,
  p_end date,
  p_group_by text DEFAULT 'employee',
  p_category text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cat text := NULLIF(btrim(COALESCE(p_category, '')), '');
  v_scheduled_count int;
  v_rows jsonb;
  v_totals jsonb;
BEGIN
  IF NOT private.has_perm('attendance.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing attendance.read permission' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)::int INTO v_scheduled_count
  FROM generate_series(p_start, p_end, INTERVAL '1 day') AS d
  WHERE private.is_scheduled_day(d::date, NULL);

  IF p_group_by = 'employee' THEN
    WITH per_emp AS (
      SELECT
        e.id AS employee_id,
        e.employee_code,
        e.full_name,
        comp.category,
        COUNT(*) FILTER (WHERE a.status = 'present')::int AS present_count,
        COUNT(*) FILTER (WHERE a.status = 'half_day')::int AS half_day_count,
        COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent_count,
        COUNT(*) FILTER (WHERE a.on_off_day AND a.status IN ('present', 'half_day'))::int AS holiday_override_count,
        GREATEST(0, (
          SELECT COUNT(*)::int
          FROM generate_series(GREATEST(p_start, e.joining_date), LEAST(p_end, COALESCE(e.exit_date, p_end)), INTERVAL '1 day') gd
          WHERE private.is_scheduled_day(gd::date, NULL)
            AND NOT EXISTS (SELECT 1 FROM app.attendance ax WHERE ax.employee_id = e.id AND ax.work_date = gd::date)
        )) AS missing_count,
        COALESCE(SUM(a.day_factor), 0)::numeric(8,2) AS payable_days
      FROM app.employees e
      LEFT JOIN LATERAL (
        SELECT c.category FROM app.employee_compensation c
        WHERE c.employee_id = e.id AND c.effective_from <= p_end
        ORDER BY c.effective_from DESC LIMIT 1
      ) comp ON true
      LEFT JOIN app.attendance a
        ON a.employee_id = e.id AND a.work_date BETWEEN p_start AND p_end
      WHERE e.joining_date <= p_end
        AND (e.exit_date IS NULL OR e.exit_date >= p_start)
        AND (v_cat IS NULL OR comp.category = v_cat)
      GROUP BY e.id, e.employee_code, e.full_name, comp.category, e.joining_date, e.exit_date
    )
    SELECT
      COALESCE(jsonb_agg(to_jsonb(per_emp) ORDER BY employee_code), '[]'::jsonb),
      jsonb_build_object(
        'present_count', COALESCE(SUM(present_count), 0),
        'half_day_count', COALESCE(SUM(half_day_count), 0),
        'absent_count', COALESCE(SUM(absent_count), 0),
        'missing_count', COALESCE(SUM(missing_count), 0),
        'holiday_override_count', COALESCE(SUM(holiday_override_count), 0),
        'payable_days', COALESCE(SUM(payable_days), 0)::text
      )
    INTO v_rows, v_totals
    FROM per_emp;
  ELSE
    WITH per_day AS (
      SELECT
        d::date AS work_date,
        private.is_scheduled_day(d::date, NULL) AS is_scheduled,
        COUNT(*) FILTER (WHERE a.status = 'present')::int AS present_count,
        COUNT(*) FILTER (WHERE a.status = 'half_day')::int AS half_day_count,
        COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent_count,
        COUNT(*) FILTER (WHERE a.on_off_day AND a.status IN ('present', 'half_day'))::int AS holiday_override_count
      FROM generate_series(p_start, p_end, INTERVAL '1 day') AS d
      LEFT JOIN app.attendance a ON a.work_date = d::date
      GROUP BY d::date
    )
    SELECT
      COALESCE(jsonb_agg(to_jsonb(per_day) ORDER BY work_date), '[]'::jsonb),
      jsonb_build_object(
        'present_count', COALESCE(SUM(present_count), 0),
        'half_day_count', COALESCE(SUM(half_day_count), 0),
        'absent_count', COALESCE(SUM(absent_count), 0),
        'holiday_override_count', COALESCE(SUM(holiday_override_count), 0)
      )
    INTO v_rows, v_totals
    FROM per_day;
  END IF;

  RETURN jsonb_build_object(
    'start', p_start,
    'end', p_end,
    'scheduled_days', v_scheduled_count,
    'rows', v_rows,
    'totals', v_totals
  );
END;
$$;

REVOKE ALL ON FUNCTION api.attendance_grid(date, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.save_attendance(date, jsonb, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.correct_attendance(uuid, text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.attendance_summary(date, date, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION api.attendance_grid(date, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION api.save_attendance(date, jsonb, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.correct_attendance(uuid, text, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.attendance_summary(date, date, text, text) TO authenticated;
