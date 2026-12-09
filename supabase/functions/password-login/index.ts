// Edge Function: password-login
// Authenticates a user using admin-assigned User ID (`login_id`) or legacy email + password,
// rate-limits brute-force attempts, audits failed attempts, and returns a Supabase session.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface PasswordLoginRequest {
  identifier?: string;
  password?: string;
}

interface ResolvedAccount {
  id: string;
  login_id: string;
  display_name: string;
  is_active: boolean;
  auth_email: string | null;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function getClientIp(req: Request): string {
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'unknown';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse(
        { error: 'CONFIGURATION_ERROR', message: 'Authentication service is not configured.' },
        500,
      );
    }

    const payload = (await req.json()) as PasswordLoginRequest;
    const identifier = (payload.identifier ?? '').trim();
    const password = payload.password ?? '';

    if (!identifier || !password) {
      return jsonResponse(
        { error: 'INVALID_CREDENTIALS', message: 'Invalid User ID or password.' },
        401,
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const clientIp = getClientIp(req);

    // Enforce brute-force rate limits per User ID and per IP address
    const [{ data: idAllowed, error: idRlErr }, { data: ipAllowed, error: ipRlErr }] =
      await Promise.all([
        adminClient.schema('api').rpc('edge_check_rate_limit', {
          p_bucket_key: `login-id:${identifier.toLowerCase()}`,
          p_limit: 30,
        }),
        adminClient.schema('api').rpc('edge_check_rate_limit', {
          p_bucket_key: `login-ip:${clientIp}`,
          p_limit: 60,
        }),
      ]);

    if (idRlErr || ipRlErr) {
      return jsonResponse(
        {
          error: 'RATE_LIMIT_CHECK_FAILED',
          message: (idRlErr ?? ipRlErr)?.message ?? 'Rate check failed.',
        },
        500,
      );
    }

    if (idAllowed === false || ipAllowed === false) {
      return jsonResponse(
        { error: 'RATE_LIMITED', message: 'Too many login attempts. Please wait and try again.' },
        429,
      );
    }

    const { data: resolved, error: resolveErr } = await adminClient
      .schema('api')
      .rpc('edge_resolve_login_account', { p_identifier: identifier });

    if (resolveErr) {
      return jsonResponse({ error: 'LOGIN_LOOKUP_FAILED', message: resolveErr.message }, 500);
    }

    const account = resolved as ResolvedAccount | null;
    if (!account || !account.is_active || !account.auth_email) {
      await adminClient.schema('api').rpc('edge_record_audit_event', {
        p_actor_id: account?.id ?? null,
        p_actor_name: account?.login_id ?? identifier,
        p_action: 'auth.login_failure',
        p_entity_type: 'auth',
        p_entity_id: account?.id ?? null,
        p_after_data: {
          login_id: account?.login_id ?? identifier,
          status: account && !account.is_active ? 'inactive' : 'unknown',
        },
        p_reason: null,
        p_ip: clientIp,
      });

      return jsonResponse(
        { error: 'INVALID_CREDENTIALS', message: 'Invalid User ID or password.' },
        401,
      );
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
      email: account.auth_email,
      password,
    });

    if (signInErr || !signInData.session) {
      await adminClient.schema('api').rpc('edge_record_audit_event', {
        p_actor_id: account.id,
        p_actor_name: account.display_name || account.login_id,
        p_action: 'auth.login_failure',
        p_entity_type: 'auth',
        p_entity_id: account.id,
        p_after_data: { login_id: account.login_id },
        p_reason: null,
        p_ip: clientIp,
      });

      return jsonResponse(
        { error: 'INVALID_CREDENTIALS', message: 'Invalid User ID or password.' },
        401,
      );
    }

    return jsonResponse({
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected login failure.';
    return jsonResponse({ error: 'INTERNAL_ERROR', message }, 500);
  }
});
