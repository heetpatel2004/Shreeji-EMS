// Edge Function: export-report (TRD §4.3, §9, P6.3, REP-04)
// Calls api.report_run using caller's JWT (RLS/permissions enforced), sanitizes CSV formula triggers,
// enforces export.run + AAL2 and 10/hour/user rate limit, and writes audit event.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const FORMULA_TRIGGERS = new Set(['=', '+', '-', '@', '\t', '\r']);

function sanitizeCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  const safe = FORMULA_TRIGGERS.has(s[0] ?? '') ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !authHeader) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401 });
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: meData, error: meErr } = await caller.schema('api').rpc('me');
  const perms = Array.isArray(meData?.permissions) ? (meData.permissions as string[]) : [];
  if (meErr || !perms.includes('export.run') || meData?.aal !== 'aal2') {
    return new Response(JSON.stringify({ error: 'MFA_OR_EXPORT_PERM_REQUIRED' }), { status: 403 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const windowStart = new Date();
  windowStart.setUTCMinutes(0, 0, 0);
  const bucketKey = `export-report:${String(meData.id)}`;

  const { data: rl } = await admin
    .schema('private')
    .from('rate_limits')
    .select('hit_count')
    .eq('bucket_key', bucketKey)
    .eq('window_start', windowStart.toISOString())
    .maybeSingle();

  const nextHits = (rl?.hit_count ?? 0) + 1;
  if (nextHits > 10) {
    return new Response(JSON.stringify({ error: 'RATE_LIMITED' }), { status: 429 });
  }
  await admin.schema('private').from('rate_limits').upsert({
    bucket_key: bucketKey,
    window_start: windowStart.toISOString(),
    hit_count: nextHits,
  });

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
    });
  }

  const rows = Array.isArray(result.rows) ? (result.rows as Array<Record<string, unknown>>) : [];
  const headers = rows[0] ? Object.keys(rows[0]) : [];
  const lines = [
    `# Report: ${report} | Generated IST: ${String(result.generated_at_ist ?? '')}`,
    headers.map(sanitizeCell).join(','),
    ...rows.map((r) => headers.map((h) => sanitizeCell(r[h])).join(',')),
  ];

  await admin
    .schema('app')
    .from('audit_events')
    .insert({
      actor_id: meData.id,
      actor_name: meData.display_name,
      action: 'export.run',
      entity_type: 'report',
      entity_id: report,
      after_data: { report, row_count: rows.length, filters: filters ?? {} },
    });

  return new Response(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${report}.csv"`,
    },
  });
});
