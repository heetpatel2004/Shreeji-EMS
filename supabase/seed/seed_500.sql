-- Synthetic 500-employee dataset generator for performance testing (NFR-05, P7.2)
-- Uses purely synthetic names, codes, and placeholder numbers — NEVER production PII.

DO $$
DECLARE
  v_i int;
  v_emp_id uuid;
  v_cat text;
BEGIN
  FOR v_i IN 1..500 LOOP
    v_cat := CASE WHEN v_i % 3 = 0 THEN 'daily' ELSE 'monthly' END;

    INSERT INTO app.employees (
      full_name,
      phone,
      email,
      joining_date,
      status
    ) VALUES (
      'Synthetic Employee ' || lpad(v_i::text, 3, '0'),
      '90000' || lpad(v_i::text, 5, '0'),
      'emp' || lpad(v_i::text, 3, '0') || '@synthetic.local',
      '2025-11-01'::date + (v_i % 20),
      'active'
    )
    RETURNING id INTO v_emp_id;

    INSERT INTO app.employee_compensation (
      employee_id,
      category,
      monthly_salary,
      daily_rate,
      effective_from,
      reason
    ) VALUES (
      v_emp_id,
      v_cat,
      CASE WHEN v_cat = 'monthly' THEN (18000 + (v_i % 15) * 1000)::numeric(14,2) ELSE NULL END,
      CASE WHEN v_cat = 'daily' THEN (450 + (v_i % 10) * 50)::numeric(12,2) ELSE NULL END,
      '2025-11-01'::date + (v_i % 20),
      'Synthetic seed'
    );

    -- Seed current month scheduled days attendance
    INSERT INTO app.attendance (employee_id, work_date, status)
    SELECT
      v_emp_id,
      d::date,
      CASE
        WHEN (v_i + EXTRACT(DAY FROM d)::int) % 19 = 0 THEN 'absent'
        WHEN (v_i + EXTRACT(DAY FROM d)::int) % 13 = 0 THEN 'half_day'
        ELSE 'present'
      END
    FROM private.scheduled_days('2026-11-01'::date, '2026-11-28'::date, NULL) d
    ON CONFLICT DO NOTHING;
  END LOOP;
END;
$$;
