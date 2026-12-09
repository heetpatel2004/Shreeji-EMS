// Edge Function: admin-user-ops (AUTH-01, AUTH-03, TRD §4.1, §9)
// Actions: create_user, reset_password, deactivate_user
// Requires caller JWT with `users.manage` permission.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface AdminUserOpsRequest {
  action: 'create_user' | 'reset_password' | 'deactivate_user';
  login_id?: string;
  password?: string;
  display_name?: string;
  role_name?: string;
  user_id?: string;
  reason?: string;
  expected_version?: number;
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

function buildSyntheticAuthEmail(loginId: string): string {
  const slug =
    loginId
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'user';
  const suffix = crypto.randomUUID().slice(0, 8);
  return `${slug}.${suffix}@users.shreeji-ems.com`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const authHeader = req.headers.get('Authorization') ?? '';

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !authHeader) {
      return jsonResponse(
        { error: 'UNAUTHORIZED', message: 'Missing authentication context.' },
        401,
      );
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: meData, error: meError } = await callerClient.schema('api').rpc('me');
    if (meError || !meData) {
      return jsonResponse(
        { error: 'UNAUTHORIZED', message: meError?.message ?? 'Invalid session.' },
        401,
      );
    }

    const permissions = Array.isArray(meData.permissions) ? (meData.permissions as string[]) : [];
    if (!permissions.includes('users.manage')) {
      return jsonResponse(
        {
          error: 'PERMISSION_REQUIRED',
          message: 'Requires users.manage permission.',
        },
        403,
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const payload = (await req.json()) as AdminUserOpsRequest;

    // Rate limit: 30 ops/hour per caller via `api.edge_check_rate_limit`
    const { data: allowed, error: rlErr } = await adminClient
      .schema('api')
      .rpc('edge_check_rate_limit', {
        p_bucket_key: `admin-user-ops:${String(meData.id)}`,
        p_limit: 30,
      });

    if (rlErr) {
      return jsonResponse({ error: 'RATE_LIMIT_CHECK_FAILED', message: rlErr.message }, 500);
    }
    if (allowed === false) {
      return jsonResponse(
        { error: 'RATE_LIMITED', message: 'Hourly admin user operation limit reached.' },
        429,
      );
    }

    if (payload.action === 'create_user') {
      const displayName = (payload.display_name ?? '').trim();
      const loginIdInput = (payload.login_id ?? '').trim();
      const password = payload.password ?? '';
      const roleName = (payload.role_name ?? '').trim();

      if (!displayName || !roleName || password.length < 8 || password.length > 128) {
        return jsonResponse(
          {
            error: 'VALIDATION_ERROR',
            message: 'Display name, role, and a password of 8–128 characters are required.',
          },
          400,
        );
      }

      const { data: validated, error: validateErr } = await adminClient
        .schema('api')
        .rpc('edge_validate_create_user', {
          p_role_name: roleName,
          p_login_id: loginIdInput || null,
        });

      if (validateErr || !validated?.login_id) {
        return jsonResponse(
          {
            error: 'USER_VALIDATION_FAILED',
            message: validateErr?.message ?? 'Invalid user parameters.',
          },
          400,
        );
      }

      const canonicalLoginId = String(validated.login_id);
      const syntheticEmail = buildSyntheticAuthEmail(canonicalLoginId);

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: syntheticEmail,
        password,
        email_confirm: true,
        user_metadata: {
          display_name: displayName,
          login_id: canonicalLoginId,
        },
      });

      if (createErr || !created.user) {
        return jsonResponse(
          {
            error: 'CREATE_USER_FAILED',
            message: createErr?.message ?? 'Unable to create user credential.',
          },
          400,
        );
      }

      const userId = created.user.id;

      const { error: profileErr } = await adminClient
        .schema('api')
        .rpc('edge_provision_user_profile', {
          p_user_id: userId,
          p_login_id: canonicalLoginId,
          p_display_name: displayName,
          p_role_name: roleName,
          p_actor_id: meData.id,
          p_actor_name: meData.display_name,
          p_reason: payload.reason ?? 'Admin created user credential',
          p_email: '',
        });

      if (profileErr) {
        await adminClient.auth.admin.deleteUser(userId);
        return jsonResponse({ error: 'PROFILE_CREATE_FAILED', message: profileErr.message }, 500);
      }

      return jsonResponse(
        {
          user_id: userId,
          login_id: canonicalLoginId,
          status: 'active',
        },
        201,
      );
    }

    if (payload.action === 'reset_password') {
      const targetId = (payload.user_id ?? '').trim();
      const password = payload.password ?? '';
      const reason = (payload.reason ?? '').trim() || 'Admin password reset';

      if (!targetId || password.length < 8 || password.length > 128) {
        return jsonResponse(
          {
            error: 'VALIDATION_ERROR',
            message: 'Target user and a password of 8–128 characters are required.',
          },
          400,
        );
      }

      const { data: summary, error: sumErr } = await adminClient
        .schema('api')
        .rpc('edge_profile_summary', { p_user_id: targetId });

      if (sumErr || !summary?.id) {
        return jsonResponse({ error: 'NOT_FOUND', message: 'User profile not found.' }, 404);
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(targetId, {
        password,
      });

      if (updateErr) {
        return jsonResponse({ error: 'PASSWORD_RESET_FAILED', message: updateErr.message }, 400);
      }

      if (targetId !== meData.id) {
        await adminClient.auth.admin.signOut(targetId, 'global');
      }

      await adminClient.schema('api').rpc('edge_record_audit_event', {
        p_actor_id: meData.id,
        p_actor_name: meData.display_name,
        p_action: 'user.password_reset',
        p_entity_type: 'profile',
        p_entity_id: targetId,
        p_after_data: {
          login_id: summary.login_id,
          sessions_revoked: targetId !== meData.id,
        },
        p_reason: reason,
        p_ip: null,
      });

      return jsonResponse({
        user_id: targetId,
        login_id: summary.login_id,
        status: 'password_reset',
      });
    }

    if (payload.action === 'deactivate_user') {
      const targetId = payload.user_id ?? '';
      const reason = (payload.reason ?? '').trim();
      if (!targetId || !reason || targetId === meData.id) {
        return jsonResponse(
          { error: 'VALIDATION_ERROR', message: 'Target user and reason are required.' },
          400,
        );
      }

      let expectedVersion = payload.expected_version;
      if (typeof expectedVersion !== 'number') {
        const { data: verData, error: verErr } = await adminClient
          .schema('api')
          .rpc('edge_profile_row_version', { p_user_id: targetId });
        if (verErr || typeof verData !== 'number') {
          return jsonResponse({ error: 'NOT_FOUND', message: 'User profile not found.' }, 404);
        }
        expectedVersion = verData;
      }

      const { error: deactErr } = await callerClient.schema('api').rpc('set_user_active', {
        p_user_id: targetId,
        p_is_active: false,
        p_reason: reason,
        p_expected_version: expectedVersion,
      });

      if (deactErr) {
        return jsonResponse({ error: 'DEACTIVATE_FAILED', message: deactErr.message }, 400);
      }

      await adminClient.auth.admin.signOut(targetId, 'global');
      return jsonResponse({ user_id: targetId, status: 'deactivated' });
    }

    return jsonResponse({ error: 'UNSUPPORTED_ACTION', message: 'Unsupported action.' }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected Edge Function failure.';
    return jsonResponse({ error: 'INTERNAL_ERROR', message }, 500);
  }
});
