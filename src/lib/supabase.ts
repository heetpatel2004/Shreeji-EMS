import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { prepareSessionScopedAuthStorage } from '@/lib/auth-session';
import type { Database } from '@/lib/database.types';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

let client: SupabaseClient<Database> | null = null;

/**
 * Returns the browser Supabase client using only the public anon/publishable key.
 * Persists sessions in sessionStorage (with close/restore guards) so closing the
 * site without signing out drops the active session.
 * Returns null when environment variables are not yet configured.
 */
export function getSupabaseClient(): SupabaseClient<Database> | null {
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }
  if (!client) {
    const storage = prepareSessionScopedAuthStorage();
    client = createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        ...(storage ? { storage } : {}),
      },
    });
  }
  return client;
}
