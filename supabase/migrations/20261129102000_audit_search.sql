-- P1.4 Audit Explorer RPCs (AUD-01, AUD-02, E-27)
-- Requires permission `audit.view` + AAL2

CREATE OR REPLACE FUNCTION api.audit_search(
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
  v_page int := GREATEST(1, COALESCE(p_page, 1));
  v_page_size int := LEAST(100, GREATEST(1, COALESCE(p_page_size, 25)));
  v_offset int := (v_page - 1) * v_page_size;
  v_actor text := NULLIF(btrim(p_filters ->> 'actor'), '');
  v_entity_type text := NULLIF(btrim(p_filters ->> 'entity_type'), '');
  v_action text := NULLIF(btrim(p_filters ->> 'action'), '');
  v_entity_id text := NULLIF(btrim(p_filters ->> 'entity_id'), '');
  v_date_from date := NULLIF(p_filters ->> 'date_from', '')::date;
  v_date_to date := NULLIF(p_filters ->> 'date_to', '')::date;
  v_total bigint;
  v_rows jsonb;
BEGIN
  IF NOT private.has_perm('audit.view') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing audit.view permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.require_aal2();

  SELECT count(*)
  INTO v_total
  FROM app.audit_events a
  WHERE (v_actor IS NULL OR a.actor_name ILIKE '%' || v_actor || '%' OR a.actor_id::text = v_actor)
    AND (v_entity_type IS NULL OR a.entity_type = v_entity_type)
    AND (v_action IS NULL OR a.action ILIKE '%' || v_action || '%')
    AND (v_entity_id IS NULL OR a.entity_id = v_entity_id)
    AND (v_date_from IS NULL OR (a.occurred_at AT TIME ZONE 'Asia/Kolkata')::date >= v_date_from)
    AND (v_date_to IS NULL OR (a.occurred_at AT TIME ZONE 'Asia/Kolkata')::date <= v_date_to);

  SELECT COALESCE(
    jsonb_agg(row_obj),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', a.id,
      'occurred_at', a.occurred_at,
      'actor_id', a.actor_id,
      'actor_name', a.actor_name,
      'action', a.action,
      'entity_type', a.entity_type,
      'entity_id', a.entity_id,
      'reason', a.reason
    ) AS row_obj
    FROM app.audit_events a
    WHERE (v_actor IS NULL OR a.actor_name ILIKE '%' || v_actor || '%' OR a.actor_id::text = v_actor)
      AND (v_entity_type IS NULL OR a.entity_type = v_entity_type)
      AND (v_action IS NULL OR a.action ILIKE '%' || v_action || '%')
      AND (v_entity_id IS NULL OR a.entity_id = v_entity_id)
      AND (v_date_from IS NULL OR (a.occurred_at AT TIME ZONE 'Asia/Kolkata')::date >= v_date_from)
      AND (v_date_to IS NULL OR (a.occurred_at AT TIME ZONE 'Asia/Kolkata')::date <= v_date_to)
    ORDER BY a.occurred_at DESC
    LIMIT v_page_size OFFSET v_offset
  ) sub;

  RETURN jsonb_build_object(
    'rows', v_rows,
    'total', v_total,
    'page', v_page,
    'page_size', v_page_size
  );
END;
$$;

CREATE OR REPLACE FUNCTION api.audit_diff(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row app.audit_events%ROWTYPE;
BEGIN
  IF NOT private.has_perm('audit.view') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Missing audit.view permission' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.require_aal2();

  SELECT * INTO v_row FROM app.audit_events WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Audit event not found' USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'occurred_at', v_row.occurred_at,
    'actor_id', v_row.actor_id,
    'actor_name', v_row.actor_name,
    'action', v_row.action,
    'entity_type', v_row.entity_type,
    'entity_id', v_row.entity_id,
    'before_data', private.redact_jsonb(v_row.before_data),
    'after_data', private.redact_jsonb(v_row.after_data),
    'reason', v_row.reason,
    'ip', v_row.ip,
    'request_id', v_row.request_id
  );
END;
$$;

REVOKE ALL ON FUNCTION api.audit_search(jsonb, int, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.audit_diff(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.audit_search(jsonb, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION api.audit_diff(uuid) TO authenticated;
