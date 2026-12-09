-- Interactive Dashboard Attendance Graphs & Top Performers Leaderboard (DASH-01, DASH-02, E-12)
-- Authoritative attendance trend, status distribution, streak, and performance scoring in Postgres.

CREATE OR REPLACE FUNCTION api.dashboard_attendance_analytics(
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
  v_daily_trend jsonb := '[]'::jsonb;
  v_top_employees jsonb := '[]'::jsonb;
  v_needs_attention jsonb := '[]'::jsonb;
  v_summary jsonb;
  v_total_ranked int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.profiles p WHERE p.id = auth.uid() AND p.is_active = true) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Active user required' USING ERRCODE = 'P0001';
  END IF;

  IF NOT private.has_perm('attendance.read') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing attendance.read permission' USING ERRCODE = 'P0001';
  END IF;

  IF v_end < v_start THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: End date cannot be before start date' USING ERRCODE = 'P0001';
  END IF;

  IF (v_end - v_start) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Date range cannot exceed 366 days' USING ERRCODE = 'P0001';
  END IF;

  -- Daily attendance trend respecting category & joining/exit dates
  WITH scoped_employees AS (
    SELECT
      e.id,
      e.employee_code,
      e.full_name,
      e.status,
      e.joining_date,
      e.exit_date,
      comp.category
    FROM app.employees e
    LEFT JOIN LATERAL (
      SELECT c.category
      FROM app.employee_compensation c
      WHERE c.employee_id = e.id
        AND c.effective_from <= v_end
      ORDER BY c.effective_from DESC
      LIMIT 1
    ) comp ON true
    WHERE e.joining_date <= v_end
      AND (e.exit_date IS NULL OR e.exit_date >= v_start)
      AND (v_cat IS NULL OR comp.category = v_cat)
      AND (
        e.status = 'active'
        OR EXISTS (
          SELECT 1
          FROM app.attendance ax
          WHERE ax.employee_id = e.id
            AND ax.work_date BETWEEN v_start AND v_end
        )
      )
  ),
  days AS (
    SELECT
      gs::date AS work_date,
      private.is_scheduled_day(gs::date, NULL) AS is_scheduled,
      (
        SELECT h.name
        FROM app.calendar_holidays h
        WHERE h.holiday_date = gs::date
        LIMIT 1
      ) AS holiday_name
    FROM generate_series(v_start, v_end, INTERVAL '1 day') AS gs
  ),
  daily_stats AS (
    SELECT
      d.work_date,
      d.is_scheduled,
      d.holiday_name,
      COUNT(se.id)::int AS eligible_count,
      COUNT(a.id) FILTER (WHERE a.status = 'present')::int AS present_count,
      COUNT(a.id) FILTER (WHERE a.status = 'half_day')::int AS half_day_count,
      COUNT(a.id) FILTER (WHERE a.status = 'absent')::int AS absent_count,
      COUNT(a.id) FILTER (WHERE a.on_off_day AND a.status IN ('present', 'half_day'))::int AS holiday_override_count,
      CASE
        WHEN d.is_scheduled THEN COUNT(se.id) FILTER (WHERE a.id IS NULL AND se.status = 'active')::int
        ELSE 0
      END AS unmarked_count,
      COALESCE(SUM(a.day_factor), 0)::numeric(8,2) AS payable_days
    FROM days d
    LEFT JOIN scoped_employees se
      ON se.joining_date <= d.work_date
      AND (se.exit_date IS NULL OR se.exit_date >= d.work_date)
    LEFT JOIN app.attendance a
      ON a.employee_id = se.id
      AND a.work_date = d.work_date
    GROUP BY d.work_date, d.is_scheduled, d.holiday_name
  ),
  daily_formatted AS (
    SELECT
      work_date,
      is_scheduled,
      holiday_name,
      eligible_count,
      present_count,
      half_day_count,
      absent_count,
      unmarked_count,
      holiday_override_count,
      payable_days,
      CASE
        WHEN eligible_count > 0 AND (is_scheduled OR payable_days > 0)
        THEN LEAST(100.0, round((payable_days * 100.0) / eligible_count, 1))
        ELSE NULL
      END AS attendance_rate_pct
    FROM daily_stats
    ORDER BY work_date ASC
  )
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'work_date', df.work_date,
          'is_scheduled', df.is_scheduled,
          'holiday_name', df.holiday_name,
          'eligible_count', df.eligible_count,
          'present_count', df.present_count,
          'half_day_count', df.half_day_count,
          'absent_count', df.absent_count,
          'unmarked_count', df.unmarked_count,
          'holiday_override_count', df.holiday_override_count,
          'payable_days', df.payable_days::text,
          'attendance_rate_pct', df.attendance_rate_pct
        )
        ORDER BY df.work_date ASC
      ),
      '[]'::jsonb
    ),
    jsonb_build_object(
      'scheduled_days', COUNT(*) FILTER (WHERE df.is_scheduled)::int,
      'present_count', COALESCE(SUM(df.present_count), 0)::int,
      'half_day_count', COALESCE(SUM(df.half_day_count), 0)::int,
      'absent_count', COALESCE(SUM(df.absent_count), 0)::int,
      'unmarked_count', COALESCE(SUM(df.unmarked_count), 0)::int,
      'holiday_override_count', COALESCE(SUM(df.holiday_override_count), 0)::int,
      'total_payable_days', COALESCE(SUM(df.payable_days), 0)::numeric(10,2)::text,
      'overall_attendance_pct', CASE
        WHEN COALESCE(SUM(CASE WHEN df.is_scheduled THEN df.eligible_count ELSE 0 END), 0) > 0
        THEN LEAST(
          100.0,
          round(
            (COALESCE(SUM(df.payable_days), 0) * 100.0)
            / SUM(CASE WHEN df.is_scheduled THEN df.eligible_count ELSE 0 END),
            1
          )
        )
        ELSE 0.0
      END
    )
  INTO v_daily_trend, v_summary
  FROM daily_formatted df;

  -- Per-employee attendance performance scoring & current streak
  WITH scoped_employees AS (
    SELECT
      e.id,
      e.employee_code,
      e.full_name,
      e.status,
      e.joining_date,
      e.exit_date,
      comp.category
    FROM app.employees e
    LEFT JOIN LATERAL (
      SELECT c.category
      FROM app.employee_compensation c
      WHERE c.employee_id = e.id
        AND c.effective_from <= v_end
      ORDER BY c.effective_from DESC
      LIMIT 1
    ) comp ON true
    WHERE e.joining_date <= v_end
      AND (e.exit_date IS NULL OR e.exit_date >= v_start)
      AND (v_cat IS NULL OR comp.category = v_cat)
      AND (
        e.status = 'active'
        OR EXISTS (
          SELECT 1
          FROM app.attendance ax
          WHERE ax.employee_id = e.id
            AND ax.work_date BETWEEN v_start AND v_end
        )
      )
  ),
  emp_metrics AS (
    SELECT
      se.id AS employee_id,
      se.employee_code,
      se.full_name,
      COALESCE(se.category, 'unassigned') AS category,
      (
        SELECT COUNT(*)::int
        FROM generate_series(
          GREATEST(v_start, se.joining_date),
          LEAST(v_end, COALESCE(se.exit_date, v_end)),
          INTERVAL '1 day'
        ) gd
        WHERE private.is_scheduled_day(gd::date, NULL)
      ) AS scheduled_days,
      COUNT(a.id) FILTER (WHERE a.status = 'present')::int AS present_count,
      COUNT(a.id) FILTER (WHERE a.status = 'half_day')::int AS half_day_count,
      COUNT(a.id) FILTER (WHERE a.status = 'absent')::int AS absent_count,
      COUNT(a.id) FILTER (WHERE a.on_off_day AND a.status IN ('present', 'half_day'))::int AS holiday_override_count,
      (
        SELECT COUNT(*)::int
        FROM generate_series(
          GREATEST(v_start, se.joining_date),
          LEAST(v_end, COALESCE(se.exit_date, v_end)),
          INTERVAL '1 day'
        ) gd
        WHERE private.is_scheduled_day(gd::date, NULL)
          AND se.status = 'active'
          AND NOT EXISTS (
            SELECT 1
            FROM app.attendance ax
            WHERE ax.employee_id = se.id
              AND ax.work_date = gd::date
          )
      ) AS unmarked_count,
      COALESCE(SUM(a.day_factor), 0)::numeric(8,2) AS payable_days,
      (
        WITH last_break AS (
          SELECT MAX(brk_date) AS dt
          FROM (
            SELECT ax.work_date AS brk_date
            FROM app.attendance ax
            WHERE ax.employee_id = se.id
              AND ax.work_date BETWEEN v_start AND v_end
              AND ax.status IN ('absent', 'half_day')
            UNION ALL
            SELECT gd::date AS brk_date
            FROM generate_series(
              GREATEST(v_start, se.joining_date),
              LEAST(v_end, COALESCE(se.exit_date, v_end)),
              INTERVAL '1 day'
            ) gd
            WHERE private.is_scheduled_day(gd::date, NULL)
              AND gd::date < LEAST(v_today, v_end)
              AND NOT EXISTS (
                SELECT 1
                FROM app.attendance ax
                WHERE ax.employee_id = se.id
                  AND ax.work_date = gd::date
              )
          ) breaks
        )
        SELECT COUNT(*)::int
        FROM app.attendance ax
        WHERE ax.employee_id = se.id
          AND ax.work_date BETWEEN v_start AND v_end
          AND ax.status = 'present'
          AND ax.work_date > COALESCE((SELECT dt FROM last_break), '1900-01-01'::date)
      ) AS streak_days
    FROM scoped_employees se
    LEFT JOIN app.attendance a
      ON a.employee_id = se.id
      AND a.work_date BETWEEN v_start AND v_end
    GROUP BY
      se.id,
      se.employee_code,
      se.full_name,
      se.status,
      se.joining_date,
      se.exit_date,
      se.category
  ),
  scored AS (
    SELECT
      em.*,
      CASE
        WHEN em.scheduled_days > 0
        THEN LEAST(100.0, round((em.payable_days * 100.0) / em.scheduled_days, 1))
        WHEN em.payable_days > 0 THEN 100.0
        ELSE 0.0
      END AS attendance_pct
    FROM emp_metrics em
  )
  SELECT
    COUNT(*)::int,
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'employee_id', t.employee_id,
            'employee_code', t.employee_code,
            'full_name', t.full_name,
            'category', t.category,
            'scheduled_days', t.scheduled_days,
            'present_count', t.present_count,
            'half_day_count', t.half_day_count,
            'absent_count', t.absent_count,
            'unmarked_count', t.unmarked_count,
            'holiday_override_count', t.holiday_override_count,
            'payable_days', t.payable_days::text,
            'streak_days', t.streak_days,
            'attendance_pct', t.attendance_pct
          )
          ORDER BY
            t.attendance_pct DESC,
            t.payable_days DESC,
            t.present_count DESC,
            t.holiday_override_count DESC,
            t.absent_count ASC,
            t.employee_code ASC
        )
        FROM (
          SELECT *
          FROM scored
          ORDER BY
            attendance_pct DESC,
            payable_days DESC,
            present_count DESC,
            holiday_override_count DESC,
            absent_count ASC,
            employee_code ASC
          LIMIT 10
        ) t
      ),
      '[]'::jsonb
    ),
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'employee_id', n.employee_id,
            'employee_code', n.employee_code,
            'full_name', n.full_name,
            'category', n.category,
            'scheduled_days', n.scheduled_days,
            'present_count', n.present_count,
            'half_day_count', n.half_day_count,
            'absent_count', n.absent_count,
            'unmarked_count', n.unmarked_count,
            'holiday_override_count', n.holiday_override_count,
            'payable_days', n.payable_days::text,
            'streak_days', n.streak_days,
            'attendance_pct', n.attendance_pct
          )
          ORDER BY
            n.attendance_pct ASC,
            n.absent_count DESC,
            n.unmarked_count DESC,
            n.employee_code ASC
        )
        FROM (
          SELECT *
          FROM scored
          WHERE absent_count > 0 OR unmarked_count > 0 OR half_day_count > 0 OR attendance_pct < 100.0
          ORDER BY
            attendance_pct ASC,
            absent_count DESC,
            unmarked_count DESC,
            employee_code ASC
          LIMIT 10
        ) n
      ),
      '[]'::jsonb
    )
  INTO v_total_ranked, v_top_employees, v_needs_attention
  FROM scored;

  RETURN jsonb_build_object(
    'start', v_start,
    'end', v_end,
    'daily_trend', v_daily_trend,
    'summary', v_summary,
    'total_employees_ranked', v_total_ranked,
    'top_employees', v_top_employees,
    'needs_attention', v_needs_attention
  );
END;
$$;

REVOKE ALL ON FUNCTION api.dashboard_attendance_analytics(date, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.dashboard_attendance_analytics(date, date, text) TO authenticated;
