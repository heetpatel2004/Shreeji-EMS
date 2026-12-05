// Edge Function: export-report (TRD §4.3, §9, P6.3, REP-04)
// Calls api.report_run using caller's JWT (RLS/permissions enforced), sanitizes CSV formula triggers,
// enforces export.run + AAL2 and 10/hour/user rate limit, and writes audit event.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const FORMULA_TRIGGERS = new Set(['=', '+', '-', '@', '\t', '\r']);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function sanitizeCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  const safe = FORMULA_TRIGGERS.has(s[0] ?? '') ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !authHeader) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: meData, error: meErr } = await caller.schema('api').rpc('me');
  const perms = Array.isArray(meData?.permissions) ? (meData.permissions as string[]) : [];
  if (meErr || !perms.includes('export.run') || meData?.aal !== 'aal2') {
    return new Response(JSON.stringify({ error: 'MFA_OR_EXPORT_PERM_REQUIRED' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { data: allowed, error: rlErr } = await admin.schema('api').rpc('edge_check_rate_limit', {
    p_bucket_key: `export-report:${String(meData.id)}`,
    p_limit: 10,
  });

  if (rlErr) {
    return new Response(JSON.stringify({ error: rlErr.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (allowed === false) {
    return new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
      status: 429,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { report, filters } = (await req.json()) as {
    report: string;
    filters?: Record<string, unknown>;
  };

  const { data: result, error: repErr } = await caller.schema('api').rpc('report_run', {
    p_report: report,
    p_filters: filters ?? {},
    p_page: 1,
    p_page_size: 5000,
  });

  if (repErr || !result) {
    return new Response(JSON.stringify({ error: repErr?.message ?? 'REPORT_FAILED' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const rows = Array.isArray(result.rows) ? (result.rows as Array<Record<string, unknown>>) : [];
  const headers = rows[0] ? Object.keys(rows[0]) : [];
  const lines = [
    `# Report: ${report} | Generated IST: ${String(result.generated_at_ist ?? '')}`,
    headers.map(sanitizeCell).join(','),
    ...rows.map((r) => headers.map((h) => sanitizeCell(r[h])).join(',')),
  ];

  await admin.schema('api').rpc('edge_record_audit_event', {
    p_actor_id: meData.id,
    p_actor_name: meData.display_name,
    p_action: 'export.run',
    p_entity_type: 'report',
    p_entity_id: report,
    p_after_data: { report, row_count: rows.length, filters: filters ?? {} },
  });

  return new Response(lines.join('\n'), {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${report}.csv"`,
    },
  });
});
