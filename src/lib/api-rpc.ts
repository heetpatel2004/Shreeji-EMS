import { getSupabaseClient } from '@/lib/supabase';

/**
 * Calls a Postgres RPC exposed in the `api` schema without using `any`.
 */
export async function callApiRpc<TResult>(
  fnName: string,
  params?: Record<string, unknown>,
): Promise<TResult> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'SUPABASE_NOT_CONFIGURED: Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.',
    );
  }

  const apiSchema = (
    client as unknown as {
      schema: (name: string) => {
        rpc: (
          fn: string,
          args?: Record<string, unknown>,
        ) => Promise<{ data: TResult | null; error: { message: string; code?: string } | null }>;
      };
    }
  ).schema('api');

  const { data, error } = await apiSchema.rpc(fnName, params);
  if (error) {
    throw new Error(error.message);
  }
  return data as TResult;
}

/**
 * Invokes a Supabase Edge Function with typed response handling.
 */
export async function invokeEdgeFunction<TResult>(
  fnName: string,
  body: Record<string, unknown>,
): Promise<TResult> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'SUPABASE_NOT_CONFIGURED: Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.',
    );
  }

  const functionsApi = client.functions as unknown as {
    invoke: (
      name: string,
      options: { body: Record<string, unknown> },
    ) => Promise<{
      data: TResult | null;
      error: { message: string; context?: Response } | null;
    }>;
  };

  const { data, error } = await functionsApi.invoke(fnName, { body });
  if (error) {
    let detailedMessage = error.message;
    const response = error.context;
    if (response && typeof response.json === 'function') {
      try {
        const errBody = (await response.json()) as { error?: string; message?: string };
        if (errBody.message && errBody.error) {
          detailedMessage = `${errBody.error}: ${errBody.message}`;
        } else if (errBody.message || errBody.error) {
          detailedMessage = errBody.message ?? errBody.error ?? detailedMessage;
        }
      } catch {
        // Keep fallback error.message when response body is not JSON
      }
    }
    throw new Error(detailedMessage);
  }
  return data as TResult;
}
