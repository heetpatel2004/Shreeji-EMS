// Edge Function: admin-user-ops (TRD §4.1, §9, P1.2)
// Actions: create_user, deactivate_user, resend_invite
// Requires caller JWT with `users.manage` permission + AAL2.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface AdminUserOpsRequest {
  action: 'create_user' | 'deactivate_user' | 'resend_invite';
  email?: string;
  display_name?: string;
  role_name?: string;
  user_id?: string;
  reason?: string;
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !authHeader) {
    return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
  }

  // Verify caller session & permissions using caller's JWT
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: meData, error: meError } = await callerClient.schema('api').rpc('me');
  if (meError || !meData) {
    return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
  }

  const permissions = Array.isArray(meData.permissions) ? (meData.permissions as string[]) : [];
  if (!permissions.includes('users.manage') || meData.aal !== 'aal2') {
    return jsonResponse({ error: 'MFA_OR_PERMISSION_REQUIRED' }, 403);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const payload = (await req.json()) as AdminUserOpsRequest;

  // Rate limit: 30 ops/hour per caller
  const windowStart = new Date();
  windowStart.setUTCMinutes(0, 0, 0);
  const bucketKey = `admin-user-ops:${String(meData.id)}`;
  const { data: rl } = await adminClient
    .schema('private')
    .from('rate_limits')
    .select('hit_count')
    .eq('bucket_key', bucketKey)
    .eq('window_start', windowStart.toISOString())
    .maybeSingle();

  const nextCount = (rl?.hit_count ?? 0) + 1;
  if (nextCount > 30) {
    return jsonResponse({ error: 'RATE_LIMITED' }, 429);
  }
  await adminClient.schema('private').from('rate_limits').upsert({
    bucket_key: bucketKey,
    window_start: windowStart.toISOString(),
    hit_count: nextCount,
  });

  if (payload.action === 'create_user') {
    const email = (payload.email ?? '').trim().toLowerCase();
    const displayName = (payload.display_name ?? '').trim();
    const roleName = (payload.role_name ?? '').trim();

    if (!email || !displayName || !roleName) {
      return jsonResponse({ error: 'VALIDATION_ERROR' }, 400);
    }

    const { data: roleRow, error: roleErr } = await adminClient
      .schema('app')
      .from('roles')
      .select('id, name')
      .eq('name', roleName)
      .single();

    if (roleErr || !roleRow) {
      return jsonResponse({ error: 'UNKNOWN_ROLE' }, 400);
    }

    const { data: invited, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(
      email,
      {
        data: { display_name: displayName },
      },
    );

    if (inviteErr || !invited.user) {
      return jsonResponse({ error: 'INVITE_FAILED', message: inviteErr?.message }, 400);
    }

    const { error: profileErr } = await adminClient.schema('app').from('profiles').insert({
      id: invited.user.id,
      email,
      display_name: displayName,
      role_id: roleRow.id,
      is_active: true,
      created_by: meData.id,
      updated_by: meData.id,
    });

    if (profileErr) {
      return jsonResponse({ error: 'PROFILE_CREATE_FAILED' }, 500);
    }

    await adminClient
      .schema('app')
      .from('audit_events')
      .insert({
        actor_id: meData.id,
        actor_name: meData.display_name,
        action: 'user.invited',
        entity_type: 'profile',
        entity_id: invited.user.id,
        after_data: { email, display_name: displayName, role_name: roleName },
        reason: payload.reason ?? 'Admin invite',
      });

    return jsonResponse({ user_id: invited.user.id, status: 'invited' }, 201);
  }

  if (payload.action === 'deactivate_user') {
    const targetId = payload.user_id ?? '';
    const reason = (payload.reason ?? '').trim();
    if (!targetId || !reason || targetId === meData.id) {
      return jsonResponse({ error: 'VALIDATION_ERROR' }, 400);
    }

    const { error: deactErr } = await callerClient.schema('api').rpc('set_user_active', {
      p_user_id: targetId,
      p_is_active: false,
      p_reason: reason,
      p_expected_version: 1,
    });

    if (deactErr) {
      return jsonResponse({ error: deactErr.message }, 400);
    }

    await adminClient.auth.admin.signOut(targetId, 'global');
    return jsonResponse({ user_id: targetId, status: 'deactivated' });
  }

  if (payload.action === 'resend_invite') {
    const email = (payload.email ?? '').trim().toLowerCase();
    if (!email) {
      return jsonResponse({ error: 'VALIDATION_ERROR' }, 400);
    }
    const { error: resendErr } = await adminClient.auth.admin.inviteUserByEmail(email);
    if (resendErr) {
      return jsonResponse({ error: 'RESEND_FAILED' }, 400);
    }
    return jsonResponse({ email, status: 'resent' });
  }

  return jsonResponse({ error: 'UNSUPPORTED_ACTION' }, 400);
});
