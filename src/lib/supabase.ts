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

const KNOWN_SUPABASE_SUBPATHS = [
  '/rest/v1',
  '/rest',
  '/auth/v1',
  '/auth',
  '/realtime/v1',
  '/realtime',
  '/storage/v1',
  '/storage',
  '/functions/v1',
  '/functions',
  '/graphql/v1',
];

let client: SupabaseClient | null = null;
let injectedTestClient: SupabaseClient | null = null;
let productionOverrideForTesting: boolean | null = null;
let configOverrideForTesting: { url?: string; anonKey?: string } | null = null;

function stripWrappingQuotes(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value.trim().replace(/^["']|["']$/g, '').trim();
}

function readRawEnvConfig(): { url: string | undefined; anonKey: string | undefined } {
  if (configOverrideForTesting !== null) {
    return {
      url: stripWrappingQuotes(configOverrideForTesting.url),
      anonKey: stripWrappingQuotes(configOverrideForTesting.anonKey),
    };
  }
  const url = stripWrappingQuotes(
    import.meta.env.VITE_SUPABASE_URL as string | undefined
  );
  const anonKey = stripWrappingQuotes(
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
      (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)
  );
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
  const cleanUrl = stripWrappingQuotes(url);
  const cleanKey = stripWrappingQuotes(anonKey);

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

  let parsed: URL;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    return {
      configured: false,
      url: cleanUrl,
      anonKey: cleanKey,
      error:
        'Invalid VITE_SUPABASE_URL format. Expected a valid https:// Supabase project URL.',
    };
  }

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

  if (
    parsed.hostname === 'supabase.com' ||
    parsed.hostname.endsWith('.supabase.com')
  ) {
    return {
      configured: false,
      url: cleanUrl,
      anonKey: cleanKey,
      error:
        'Invalid VITE_SUPABASE_URL: use your Supabase API URL (https://<project-ref>.supabase.co), not a supabase.com dashboard URL.',
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      configured: false,
      url: cleanUrl,
      anonKey: cleanKey,
      error:
        'Invalid VITE_SUPABASE_URL: remove query parameters and hash fragments from the root project URL.',
    };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '') || '/';
  const isRootPath = normalizedPath === '/';
  const isKnownServiceSubpath = KNOWN_SUPABASE_SUBPATHS.some(
    (prefix) =>
      normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`)
  );

  if (!isRootPath && !isKnownServiceSubpath) {
    return {
      configured: false,
      url: cleanUrl,
      anonKey: cleanKey,
      error:
        'Invalid VITE_SUPABASE_URL path. Configure only the root project URL (e.g. https://<project-ref>.supabase.co) without extra path segments.',
    };
  }

  if (isKnownServiceSubpath) {
    console.warn(
      'VITE_SUPABASE_URL included a Supabase service subpath and was normalized to the root project origin.'
    );
  }

  return {
    configured: true,
    url: parsed.origin,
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

/**
 * Normalizes Supabase / PostgreSQL / network error messages into clear user-facing copy.
 */
export function formatUserFriendlySupabaseError(
  err: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();

  if (lower.includes('jwt expired') || lower.includes('invalid jwt') || lower.includes('refresh_token')) {
    return 'Your session has expired. Please sign in again and retry.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Network connection error. Please check your internet connection and try again.';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'You do not have permission to perform this action.';
  }
  if (lower.includes('duplicate key value')) {
    return 'A matching record already exists.';
  }
  return trimmed;
}
