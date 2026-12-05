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

function resolveRedirectTo(req: Request): string | undefined {
  const origin = (req.headers.get('origin') ?? '').trim();
  if (origin.startsWith('http://') || origin.startsWith('https://')) {
    return `${origin}/reset-password`;
  }
  return undefined;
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

    // Verify caller session & permissions using caller's JWT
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
    if (!permissions.includes('users.manage') || meData.aal !== 'aal2') {
      return jsonResponse(
        {
          error: 'MFA_OR_PERMISSION_REQUIRED',
          message: 'Requires users.manage permission and verified MFA (AAL2).',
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

    const redirectTo = resolveRedirectTo(req);

    if (payload.action === 'create_user') {
      const email = (payload.email ?? '').trim().toLowerCase();
      const displayName = (payload.display_name ?? '').trim();
      const roleName = (payload.role_name ?? '').trim();

      if (!email || !displayName || !roleName) {
        return jsonResponse(
          { error: 'VALIDATION_ERROR', message: 'Full name, email, and role are required.' },
          400,
        );
      }

      // Validate role and non-duplicate profile before touching auth.users
      const { error: validateErr } = await adminClient
        .schema('api')
        .rpc('edge_validate_invite', { p_role_name: roleName, p_email: email });

      if (validateErr) {
        return jsonResponse(
          { error: 'INVITE_VALIDATION_FAILED', message: validateErr.message },
          400,
        );
      }

      let userId: string | null = null;
      let delivery: 'email' | 'manual_link' = 'email';
      let inviteLink: string | null = null;
      let warningMessage: string | null = null;

      const { data: invited, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(
        email,
        {
          data: { display_name: displayName },
          ...(redirectTo ? { redirectTo } : {}),
        },
      );

      if (!inviteErr && invited.user) {
        userId = invited.user.id;
      } else {
        // Clean up any partial unconfirmed auth user if inviteUserByEmail aborted during SMTP send
        const { data: orphanId } = await adminClient
          .schema('api')
          .rpc('edge_unconfirmed_auth_user_id', { p_email: email });

        if (typeof orphanId === 'string' && orphanId) {
          await adminClient.auth.admin.deleteUser(orphanId);
        }

        // Fall back to generating a single-use invite link when SMTP refuses external recipients
        const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
          type: 'invite',
          email,
          options: {
            data: { display_name: displayName },
            ...(redirectTo ? { redirectTo } : {}),
          },
        });

        if (linkErr || !linkData?.user) {
          return jsonResponse(
            {
              error: 'INVITE_FAILED',
              message: inviteErr?.message ?? linkErr?.message ?? 'Unable to create auth user.',
            },
            400,
          );
        }

        userId = linkData.user.id;
        delivery = 'manual_link';
        inviteLink = linkData.properties?.action_link ?? null;
        warningMessage = inviteErr?.message ?? 'Invite email could not be sent via SMTP.';
      }

      const { error: profileErr } = await adminClient
        .schema('api')
        .rpc('edge_provision_user_profile', {
          p_user_id: userId,
          p_email: email,
          p_display_name: displayName,
          p_role_name: roleName,
          p_actor_id: meData.id,
          p_actor_name: meData.display_name,
          p_reason: payload.reason ?? 'Admin invite',
        });

      if (profileErr) {
        // Roll back newly created auth user so retries do not hit duplicate user errors
        await adminClient.auth.admin.deleteUser(userId);
        return jsonResponse({ error: 'PROFILE_CREATE_FAILED', message: profileErr.message }, 500);
      }

      return jsonResponse(
        {
          user_id: userId,
          status: 'invited',
          delivery,
          ...(inviteLink ? { invite_link: inviteLink, warning: warningMessage } : {}),
        },
        201,
      );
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

    if (payload.action === 'resend_invite') {
      const email = (payload.email ?? '').trim().toLowerCase();
      if (!email) {
        return jsonResponse({ error: 'VALIDATION_ERROR', message: 'Email is required.' }, 400);
      }
      const { error: resendErr } = await adminClient.auth.admin.inviteUserByEmail(
        email,
        redirectTo ? { redirectTo } : undefined,
      );
      if (!resendErr) {
        return jsonResponse({ email, status: 'resent', delivery: 'email' });
      }
      const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'invite',
        email,
        options: redirectTo ? { redirectTo } : undefined,
      });
      if (linkErr || !linkData?.properties?.action_link) {
        return jsonResponse(
          { error: 'RESEND_FAILED', message: resendErr.message || linkErr?.message },
          400,
        );
      }
      return jsonResponse({
        email,
        status: 'resent',
        delivery: 'manual_link',
        invite_link: linkData.properties.action_link,
        warning: resendErr.message,
      });
    }

    return jsonResponse({ error: 'UNSUPPORTED_ACTION', message: 'Unsupported action.' }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected Edge Function failure.';
    return jsonResponse({ error: 'INTERNAL_ERROR', message }, 500);
  }
});
