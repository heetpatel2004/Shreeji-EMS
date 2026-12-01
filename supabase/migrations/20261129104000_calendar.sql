-- P3.1 Calendar schema, versioning, and RPCs (CAL-01, CAL-02, CAL-03)

CREATE TABLE app.calendar_weekly_off (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  effective_from date NOT NULL,
  effective_to date,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1,
  CONSTRAINT chk_weekly_off_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT excl_weekly_off_no_overlap EXCLUDE USING gist (
    daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&
  )
);

CREATE TRIGGER trg_weekly_off_audit_stamps
  BEFORE INSERT OR UPDATE ON app.calendar_weekly_off
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

-- Default Thursday (4) weekly off from system start (PRD D-14)
INSERT INTO app.calendar_weekly_off (weekday, effective_from, reason)
VALUES (4, '2020-01-01', 'Default Thursday weekly off (D-14)');

CREATE TABLE app.calendar_holidays (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  holiday_date date NOT NULL UNIQUE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('public', 'company', 'exception')),
  reason text NOT NULL DEFAULT '',
  is_working_override boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  row_version int NOT NULL DEFAULT 1
);

CREATE TRIGGER trg_holidays_audit_stamps
  BEFORE INSERT OR UPDATE ON app.calendar_holidays
  FOR EACH ROW EXECUTE FUNCTION private.touch_audit_stamps();

CREATE TABLE app.calendar_versions (
  version int PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  change_note text NOT NULL DEFAULT '',
  snapshot jsonb NOT NULL
);

INSERT INTO app.calendar_versions (version, change_note, snapshot)
VALUES (
  1,
  'Initial calendar baseline (Thursday weekly off)',
  jsonb_build_object(
    'weekly_off', (SELECT COALESCE(jsonb_agg(jsonb_build_object('weekday', weekday, 'effective_from', effective_from, 'effective_to', effective_to)), '[]'::jsonb) FROM app.calendar_weekly_off),
    'holidays', '[]'::jsonb
  )
);

ALTER TABLE app.calendar_weekly_off ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.calendar_weekly_off FORCE ROW LEVEL SECURITY;
ALTER TABLE app.calendar_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.calendar_holidays FORCE ROW LEVEL SECURITY;
ALTER TABLE app.calendar_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.calendar_versions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON app.calendar_weekly_off, app.calendar_holidays, app.calendar_versions FROM PUBLIC, anon, authenticated;

CREATE POLICY weekly_off_select_read ON app.calendar_weekly_off
  FOR SELECT TO authenticated USING (private.has_perm('attendance.read') OR private.has_perm('calendar.manage'));
CREATE POLICY holidays_select_read ON app.calendar_holidays
  FOR SELECT TO authenticated USING (private.has_perm('attendance.read') OR private.has_perm('calendar.manage'));
CREATE POLICY cal_versions_select_read ON app.calendar_versions
  FOR SELECT TO authenticated USING (private.has_perm('attendance.read') OR private.has_perm('calendar.manage'));

-- Hookable period-lock guard (enforced against finalized payroll_periods once Stage F lands)
CREATE OR REPLACE FUNCTION private.ensure_period_not_finalized(p_date date)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_locked boolean := false;
BEGIN
  IF to_regclass('app.payroll_periods') IS NOT NULL THEN
    EXECUTE
      'SELECT EXISTS (
         SELECT 1 FROM app.payroll_periods
         WHERE status IN (''finalized'', ''closed'')
           AND $1 BETWEEN period_start AND period_end
       )'
    INTO v_locked
    USING p_date;

    IF v_locked THEN
      RAISE EXCEPTION 'PERIOD_LOCKED: Date % falls within a finalized payroll period', p_date
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.record_calendar_version(p_note text)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_next int;
  v_snap jsonb;
BEGIN
  SELECT COALESCE(MAX(version), 0) + 1 INTO v_next FROM app.calendar_versions;

  v_snap := jsonb_build_object(
    'weekly_off', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
        'weekday', weekday,
        'effective_from', effective_from,
        'effective_to', effective_to
      ) ORDER BY effective_from) FROM app.calendar_weekly_off),
      '[]'::jsonb
    ),
    'holidays', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
        'holiday_date', holiday_date,
        'name', name,
        'kind', kind,
        'is_working_override', is_working_override
      ) ORDER BY holiday_date) FROM app.calendar_holidays),
      '[]'::jsonb
    )
  );

  INSERT INTO app.calendar_versions (version, created_by, change_note, snapshot)
  VALUES (v_next, auth.uid(), COALESCE(NULLIF(btrim(p_note), ''), 'Calendar updated'), v_snap);

  RETURN v_next;
END;
$$;

CREATE OR REPLACE FUNCTION private.is_scheduled_day(p_date date, p_version int DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dow int := EXTRACT(DOW FROM p_date)::int;
  v_is_weekly_off boolean := false;
  v_holiday_exists boolean := false;
  v_working_override boolean := false;
  v_snap jsonb;
BEGIN
  IF p_version IS NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM app.calendar_weekly_off w
      WHERE p_date >= w.effective_from
        AND (w.effective_to IS NULL OR p_date <= w.effective_to)
        AND w.weekday = v_dow
    ) INTO v_is_weekly_off;

    SELECT true, h.is_working_override
    INTO v_holiday_exists, v_working_override
    FROM app.calendar_holidays h
    WHERE h.holiday_date = p_date;
  ELSE
    SELECT snapshot INTO v_snap FROM app.calendar_versions WHERE version = p_version;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Calendar version % not found', p_version USING ERRCODE = 'P0001';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_snap -> 'weekly_off') w
      WHERE p_date >= (w ->> 'effective_from')::date
        AND ((w ->> 'effective_to') IS NULL OR p_date <= (w ->> 'effective_to')::date)
        AND (w ->> 'weekday')::int = v_dow
    ) INTO v_is_weekly_off;

    SELECT true, COALESCE((h ->> 'is_working_override')::boolean, false)
    INTO v_holiday_exists, v_working_override
    FROM jsonb_array_elements(v_snap -> 'holidays') h
    WHERE (h ->> 'holiday_date')::date = p_date;
  END IF;

  IF COALESCE(v_holiday_exists, false) THEN
    RETURN COALESCE(v_working_override, false);
  END IF;

  RETURN NOT COALESCE(v_is_weekly_off, false);
END;
$$;

CREATE OR REPLACE FUNCTION api.upsert_holiday(
  p_date date,
  p_name text,
  p_kind text,
  p_reason text,
  p_is_working_override boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ver int;
BEGIN
  IF NOT private.has_perm('calendar.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing calendar.manage permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.ensure_period_not_finalized(p_date);

  IF p_name IS NULL OR btrim(p_name) = '' OR p_kind NOT IN ('public', 'company', 'exception') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Holiday name and valid kind required' USING ERRCODE = 'P0001';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app.calendar_holidays (holiday_date, name, kind, reason, is_working_override)
  VALUES (p_date, btrim(p_name), p_kind, btrim(p_reason), COALESCE(p_is_working_override, false))
  ON CONFLICT (holiday_date) DO UPDATE SET
    name = EXCLUDED.name,
    kind = EXCLUDED.kind,
    reason = EXCLUDED.reason,
    is_working_override = EXCLUDED.is_working_override;

  v_ver := private.record_calendar_version('Holiday upsert: ' || p_date::text || ' (' || btrim(p_name) || ')');

  PERFORM private.write_audit(
    'calendar.holiday_upserted',
    'calendar',
    p_date::text,
    NULL,
    jsonb_build_object('name', btrim(p_name), 'kind', p_kind, 'is_working_override', p_is_working_override, 'version', v_ver),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('holiday_date', p_date, 'calendar_version', v_ver);
END;
$$;

CREATE OR REPLACE FUNCTION api.remove_holiday(p_date date, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old app.calendar_holidays%ROWTYPE;
  v_ver int;
BEGIN
  IF NOT private.has_perm('calendar.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing calendar.manage permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.ensure_period_not_finalized(p_date);

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason is required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old FROM app.calendar_holidays WHERE holiday_date = p_date;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Holiday not found on %', p_date USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM app.calendar_holidays WHERE holiday_date = p_date;

  v_ver := private.record_calendar_version('Holiday removed: ' || p_date::text);

  PERFORM private.write_audit(
    'calendar.holiday_removed',
    'calendar',
    p_date::text,
    jsonb_build_object('name', v_old.name, 'kind', v_old.kind),
    jsonb_build_object('version', v_ver),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('removed_date', p_date, 'calendar_version', v_ver);
END;
$$;

CREATE OR REPLACE FUNCTION api.set_weekly_off(
  p_weekday smallint,
  p_effective_from date,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prev app.calendar_weekly_off%ROWTYPE;
  v_ver int;
BEGIN
  IF NOT private.has_perm('calendar.manage') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing calendar.manage permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.ensure_period_not_finalized(p_effective_from);

  IF p_weekday < 0 OR p_weekday > 6 OR p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid weekday (0-6) and reason required' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_prev
  FROM app.calendar_weekly_off
  WHERE effective_to IS NULL
  ORDER BY effective_from DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF p_effective_from <= v_prev.effective_from THEN
      RAISE EXCEPTION 'OVERLAP_ERROR: effective_from must be after current rule start %', v_prev.effective_from
        USING ERRCODE = 'P0001';
    END IF;
    UPDATE app.calendar_weekly_off SET effective_to = p_effective_from - 1 WHERE id = v_prev.id;
  END IF;

  INSERT INTO app.calendar_weekly_off (weekday, effective_from, reason)
  VALUES (p_weekday, p_effective_from, btrim(p_reason));

  v_ver := private.record_calendar_version('Weekly off changed to weekday ' || p_weekday::text);

  PERFORM private.write_audit(
    'calendar.weekly_off_changed',
    'calendar',
    p_effective_from::text,
    CASE WHEN v_prev.id IS NOT NULL THEN jsonb_build_object('weekday', v_prev.weekday) ELSE NULL END,
    jsonb_build_object('weekday', p_weekday, 'effective_from', p_effective_from, 'version', v_ver),
    btrim(p_reason)
  );

  RETURN jsonb_build_object('weekday', p_weekday, 'effective_from', p_effective_from, 'calendar_version', v_ver);
END;
$$;

CREATE OR REPLACE FUNCTION api.calendar_month(p_month text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_start date := (p_month || '-01')::date;
  v_end date := (v_start + INTERVAL '1 month - 1 day')::date;
  v_days jsonb;
  v_versions jsonb;
BEGIN
  IF NOT (private.has_perm('attendance.read') OR private.has_perm('calendar.manage')) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing attendance.read or calendar.manage' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'date', d::date,
      'weekday', EXTRACT(DOW FROM d)::int,
      'is_scheduled', private.is_scheduled_day(d::date, NULL),
      'holiday', (
        SELECT jsonb_build_object(
          'id', h.id,
          'name', h.name,
          'kind', h.kind,
          'reason', h.reason,
          'is_working_override', h.is_working_override
        )
        FROM app.calendar_holidays h
        WHERE h.holiday_date = d::date
      )
    ) ORDER BY d
  ), '[]'::jsonb)
  INTO v_days
  FROM generate_series(v_start, v_end, INTERVAL '1 day') AS d;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'version', v.version,
      'created_at', v.created_at,
      'change_note', v.change_note
    ) ORDER BY v.version DESC
  ), '[]'::jsonb)
  INTO v_versions
  FROM (SELECT version, created_at, change_note FROM app.calendar_versions ORDER BY version DESC LIMIT 20) v;

  RETURN jsonb_build_object(
    'month', p_month,
    'days', v_days,
    'versions', v_versions
  );
END;
$$;

REVOKE ALL ON FUNCTION api.upsert_holiday(date, text, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.remove_holiday(date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.set_weekly_off(smallint, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.calendar_month(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION api.upsert_holiday(date, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION api.remove_holiday(date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.set_weekly_off(smallint, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION api.calendar_month(text) TO authenticated;
