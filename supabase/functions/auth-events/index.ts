// Edge Function: auth-events (TRD §4.1, §9, P1.2)
// Records login success/failure events in audit_events and updates profiles.last_login_at.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface AuthWebhookPayload {
  event: 'login_success' | 'login_failure';
  user_id?: string;
  email?: string;
  ip?: string;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  const expectedSecret = Deno.env.get('AUTH_WEBHOOK_SECRET') ?? '';
  const providedSecret = req.headers.get('x-webhook-secret') ?? '';

  if (!expectedSecret || !timingSafeEqual(providedSecret, expectedSecret)) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const adminClient = createClient(supabaseUrl, serviceRoleKey);

  const payload = (await req.json()) as AuthWebhookPayload;

  if (payload.event === 'login_success' && payload.user_id) {
    await adminClient
      .schema('app')
      .from('profiles')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', payload.user_id);
  }

  await adminClient
    .schema('app')
    .from('audit_events')
    .insert({
      actor_id: payload.user_id ?? null,
      actor_name: payload.email ?? 'unknown',
      action: payload.event === 'login_success' ? 'auth.login_success' : 'auth.login_failure',
      entity_type: 'auth',
      entity_id: payload.user_id ?? null,
      after_data: { email: payload.email ?? null },
      ip: payload.ip ?? null,
    });

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
