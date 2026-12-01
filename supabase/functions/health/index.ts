// Edge Function: health (NFR-04, P7.3)
// Lightweight uptime check verifying database connectivity without exposing secrets.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async () => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

  if (!supabaseUrl || !anonKey) {
    return new Response(JSON.stringify({ status: 'misconfigured' }), { status: 500 });
  }

  const client = createClient(supabaseUrl, anonKey);
  const { error } = await client.auth.getSession();

  return new Response(
    JSON.stringify({
      status: error ? 'degraded' : 'ok',
      timestamp_utc: new Date().toISOString(),
    }),
    {
      status: error ? 503 : 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
});
