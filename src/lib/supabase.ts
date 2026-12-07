import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (
  import.meta.env.VITE_SUPABASE_URL as string | undefined
)?.trim();
const supabaseAnonKey = (
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)
)?.trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let client: SupabaseClient | null = null;
let injectedTestClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (injectedTestClient) {
    return injectedTestClient;
  }
  if (!isSupabaseConfigured || !supabaseUrl || !supabaseAnonKey) {
    return null;
  }
  if (!client) {
    client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export function isSupabaseActive(): boolean {
  return Boolean(injectedTestClient || isSupabaseConfigured);
}

/**
 * Allows injecting a mock Supabase client during unit/integration tests.
 */
export function setSupabaseClientForTesting(
  mockClient: SupabaseClient | null
): void {
  injectedTestClient = mockClient;
}
