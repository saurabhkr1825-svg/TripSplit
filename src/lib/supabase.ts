import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConfigStatus {
  configured: boolean;
  url: string | undefined;
  anonKey: string | undefined;
  error: string | null;
}

const PLACEHOLDER_PATTERNS = [
  'your-project-ref',
  'your-supabase-anon',
  'your-supabase-publishable',
  'your_supabase',
  '<your-',
  'changeme',
];

let client: SupabaseClient | null = null;
let injectedTestClient: SupabaseClient | null = null;
let productionOverrideForTesting: boolean | null = null;
let configOverrideForTesting: { url?: string; anonKey?: string } | null = null;

function readRawEnvConfig(): { url: string | undefined; anonKey: string | undefined } {
  if (configOverrideForTesting !== null) {
    return {
      url: configOverrideForTesting.url?.trim(),
      anonKey: configOverrideForTesting.anonKey?.trim(),
    };
  }
  const url = (
    import.meta.env.VITE_SUPABASE_URL as string | undefined
  )?.trim();
  const anonKey = (
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)
  )?.trim();
  return { url, anonKey };
}

function containsPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return PLACEHOLDER_PATTERNS.some((p) => lower.includes(p));
}

export function validateSupabaseConfig(
  url: string | undefined,
  anonKey: string | undefined
): SupabaseConfigStatus {
  const cleanUrl = url?.trim();
  const cleanKey = anonKey?.trim();

  if (!cleanUrl || !cleanKey) {
    return {
      configured: false,
      url: cleanUrl,
      anonKey: cleanKey,
      error:
        'Missing Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY). Production deployments require valid Supabase credentials configured at build time.',
    };
  }

  if (containsPlaceholder(cleanUrl) || containsPlaceholder(cleanKey)) {
    return {
      configured: false,
      url: cleanUrl,
      anonKey: cleanKey,
      error:
        'Placeholder Supabase environment variables detected. Replace example values with real VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY project credentials.',
    };
  }

  try {
    const parsed = new URL(cleanUrl);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) {
      return {
        configured: false,
        url: cleanUrl,
        anonKey: cleanKey,
        error:
          'Invalid VITE_SUPABASE_URL protocol. Expected an https:// Supabase project URL.',
      };
    }
  } catch {
    return {
      configured: false,
      url: cleanUrl,
      anonKey: cleanKey,
      error:
        'Invalid VITE_SUPABASE_URL format. Expected a valid https:// Supabase project URL.',
    };
  }

  return {
    configured: true,
    url: cleanUrl,
    anonKey: cleanKey,
    error: null,
  };
}

export function isProductionBuild(): boolean {
  if (productionOverrideForTesting !== null) {
    return productionOverrideForTesting;
  }
  return Boolean(import.meta.env.PROD);
}

export function getSupabaseConfigStatus(): SupabaseConfigStatus {
  const { url, anonKey } = readRawEnvConfig();
  return validateSupabaseConfig(url, anonKey);
}

const initialConfig = getSupabaseConfigStatus();
export const isSupabaseConfigured = initialConfig.configured;

export function getSupabaseClient(): SupabaseClient | null {
  if (injectedTestClient) {
    return injectedTestClient;
  }
  const status = getSupabaseConfigStatus();
  if (!status.configured || !status.url || !status.anonKey) {
    return null;
  }
  if (!client) {
    client = createClient(status.url, status.anonKey, {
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
  return Boolean(injectedTestClient || getSupabaseConfigStatus().configured);
}

/**
 * Allows injecting a mock Supabase client during unit/integration tests.
 */
export function setSupabaseClientForTesting(
  mockClient: SupabaseClient | null
): void {
  injectedTestClient = mockClient;
}

/**
 * Allows testing production environment rules deterministically inside Vitest.
 */
export function setProductionModeForTesting(value: boolean | null): void {
  productionOverrideForTesting = value;
}

/**
 * Allows testing missing/invalid Supabase environment variables inside Vitest.
 */
export function setSupabaseConfigOverrideForTesting(
  override: { url?: string; anonKey?: string } | null
): void {
  configOverrideForTesting = override;
  client = null;
}
