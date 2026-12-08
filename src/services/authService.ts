import { Session, User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../lib/supabase';
import { CurrencyCode, Member } from '../types';
import { DbProfileRow, mapProfileToMember } from '../types/database';

export interface AuthResult {
  user: User | null;
  session: Session | null;
  profile: Member | null;
  requiresEmailConfirmation?: boolean;
  error?: string;
}

const AVATAR_PALETTE = [
  '#3B5BDB',
  '#0D9488',
  '#D97706',
  '#E11D48',
  '#7C3AED',
  '#0284C7',
];

function computeAvatarMeta(name: string, seed: string): {
  shortName: string;
  avatarText: string;
  avatarColor: string;
} {
  const clean = name.trim() || 'Traveler';
  const parts = clean.split(/\s+/);
  const shortName = parts[0] || 'Traveler';
  const avatarText =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const avatarColor = AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
  return { shortName, avatarText, avatarColor };
}

export interface EmailConfirmationResult {
  verified: boolean;
  user: User | null;
  session: Session | null;
  profile: Member | null;
  nextPath: string;
  message: string;
  error?: string;
}

const DISALLOWED_AUTH_REDIRECT_PREFIXES = [
  '/auth/callback',
  '/login',
  '/register',
];

export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\')
  ) {
    return '/';
  }
  try {
    const parsed = new URL(trimmed, 'https://tripsplit.local');
    if (parsed.origin !== 'https://tripsplit.local') {
      return '/';
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
    if (
      DISALLOWED_AUTH_REDIRECT_PREFIXES.some(
        (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
      )
    ) {
      return '/';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/';
  }
}

export function hasAuthCallbackParams(search: string, hash: string): boolean {
  const sp = new URLSearchParams(search);
  const hp = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  return (
    sp.has('code') ||
    sp.has('token_hash') ||
    sp.has('error') ||
    sp.has('error_description') ||
    hp.has('access_token') ||
    hp.has('error') ||
    hp.has('error_description')
  );
}

function buildSafeEmailRedirectUrl(redirectPath?: string): string | undefined {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return undefined;
  }
  const origin =
    window.location.hostname === '127.0.0.1' && window.location.port === '5173'
      ? 'http://localhost:5173'
      : window.location.origin;
  const safePath = sanitizeNextPath(redirectPath);
  if (safePath !== '/') {
    return `${origin}/auth/callback?next=${encodeURIComponent(safePath)}`;
  }
  return `${origin}/auth/callback`;
}

const inFlightProfileEnsure = new Map<string, Promise<Member | null>>();

export async function ensureProfileForUser(user: User): Promise<Member | null> {
  const existingPromise = inFlightProfileEnsure.get(user.id);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<Member | null> => {
    const supabase = getSupabaseClient();
    if (!supabase) return null;

    const { data: existing, error: fetchErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (fetchErr) {
      throw new Error(fetchErr.message || 'Failed to verify user profile.');
    }

    if (existing) {
      return mapProfileToMember(existing as DbProfileRow);
    }

    const displayName =
      (user.user_metadata?.name as string | undefined)?.trim() ||
      user.email?.split('@')[0] ||
      'Traveler';
    const meta = computeAvatarMeta(displayName, user.id);

    const { data: inserted, error: insertErr } = await supabase
      .from('profiles')
      .upsert(
        {
          id: user.id,
          name: displayName,
          short_name: meta.shortName,
          email: user.email ?? `${user.id}@tripsplit.local`,
          avatar_color: meta.avatarColor,
          avatar_text: meta.avatarText,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (insertErr || !inserted) {
      throw new Error(
        insertErr?.message ?? 'Failed to initialize user profile in database.'
      );
    }

    return mapProfileToMember(inserted as DbProfileRow);
  })();

  inFlightProfileEnsure.set(user.id, task);
  try {
    return await task;
  } finally {
    if (inFlightProfileEnsure.get(user.id) === task) {
      inFlightProfileEnsure.delete(user.id);
    }
  }
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string,
  redirectPath?: string
): Promise<AuthResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      user: null,
      session: null,
      profile: null,
      error: 'Supabase is not configured in this environment.',
    };
  }

  const emailRedirectTo = buildSafeEmailRedirectUrl(redirectPath);

  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      ...(emailRedirectTo ? { emailRedirectTo } : {}),
      data: {
        name: name.trim(),
      },
    },
  });

  if (error) {
    return {
      user: null,
      session: null,
      profile: null,
      error: error.message,
    };
  }

  const user = data.user ?? null;
  const session = data.session ?? null;

  if (user && session) {
    try {
      const profile = await ensureProfileForUser(user);
      return { user, session, profile, requiresEmailConfirmation: false };
    } catch (err) {
      return {
        user,
        session,
        profile: null,
        error:
          err instanceof Error
            ? err.message
            : 'Account created, but profile setup failed.',
      };
    }
  }

  return {
    user,
    session: null,
    profile: null,
    requiresEmailConfirmation: true,
  };
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<AuthResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      user: null,
      session: null,
      profile: null,
      error: 'Supabase is not configured in this environment.',
    };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) {
    return {
      user: null,
      session: null,
      profile: null,
      error: error.message,
    };
  }

  const user = data.user ?? null;
  const session = data.session ?? null;
  if (!user) {
    return { user: null, session, profile: null };
  }

  try {
    const profile = await ensureProfileForUser(user);
    return { user, session, profile };
  } catch (err) {
    return {
      user,
      session,
      profile: null,
      error:
        err instanceof Error
          ? err.message
          : 'Signed in, but failed to load or create user profile.',
    };
  }
}

export async function verifyEmailConfirmationCallback(
  search: string,
  hash: string
): Promise<EmailConfirmationResult> {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(
    hash.startsWith('#') ? hash.slice(1) : hash
  );
  const nextPath = sanitizeNextPath(
    searchParams.get('next') ?? searchParams.get('redirect')
  );

  const rawError =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error') ||
    searchParams.get('error_code') ||
    hashParams.get('error_code');

  if (rawError) {
    return {
      verified: false,
      user: null,
      session: null,
      profile: null,
      nextPath,
      message: 'Email confirmation failed.',
      error: rawError.replace(/\+/g, ' '),
    };
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      verified: false,
      user: null,
      session: null,
      profile: null,
      nextPath,
      message: 'Supabase is not configured in this environment.',
      error: 'Supabase is not configured in this environment.',
    };
  }

  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const otpType = searchParams.get('type');
  const hasCallbackTokens = Boolean(
    code || tokenHash || hashParams.has('access_token')
  );

  const { data: sessionData, error: sessionErr } =
    await supabase.auth.getSession();
  if (sessionErr) {
    return {
      verified: false,
      user: null,
      session: null,
      profile: null,
      nextPath,
      message: 'Email confirmation failed.',
      error: sessionErr.message,
    };
  }

  let session = sessionData.session ?? null;

  if (!session && code && typeof supabase.auth.exchangeCodeForSession === 'function') {
    const { data: exchanged, error: exchErr } =
      await supabase.auth.exchangeCodeForSession(code);
    if (exchErr) {
      return {
        verified: false,
        user: null,
        session: null,
        profile: null,
        nextPath,
        message: 'Email confirmation failed.',
        error: exchErr.message,
      };
    }
    session = exchanged.session ?? null;
  }

  if (
    !session &&
    tokenHash &&
    (otpType === 'signup' || otpType === 'email' || otpType === 'magiclink') &&
    typeof supabase.auth.verifyOtp === 'function'
  ) {
    const { data: otpData, error: otpErr } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType,
    });
    if (otpErr) {
      return {
        verified: false,
        user: null,
        session: null,
        profile: null,
        nextPath,
        message: 'Email confirmation failed.',
        error: otpErr.message,
      };
    }
    session = otpData.session ?? null;
  }

  if (!session?.user) {
    return {
      verified: false,
      user: null,
      session: null,
      profile: null,
      nextPath,
      message: 'Email confirmation could not be verified.',
      error: hasCallbackTokens
        ? 'The confirmation link did not produce a valid authenticated session. It may have expired or already been used.'
        : 'No valid confirmation session was found. Opening this page alone does not authenticate your account—please use the full link from your email or sign in.',
    };
  }

  let verifiedUser: User = session.user;
  if (typeof supabase.auth.getUser === 'function') {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      return {
        verified: false,
        user: null,
        session: null,
        profile: null,
        nextPath,
        message: 'Email confirmation could not be verified.',
        error:
          userErr?.message ??
          'Unable to verify the returned session with Supabase Auth.',
      };
    }
    verifiedUser = userData.user;
  }

  try {
    const profile = await ensureProfileForUser(verifiedUser);
    return {
      verified: true,
      user: verifiedUser,
      session,
      profile,
      nextPath,
      message: 'Email confirmed! Your account is verified and signed in.',
    };
  } catch (err) {
    return {
      verified: false,
      user: verifiedUser,
      session,
      profile: null,
      nextPath,
      message: 'Email confirmed, but profile initialization failed.',
      error:
        err instanceof Error
          ? err.message
          : 'Failed to load or initialize user profile.',
    };
  }
}

export async function signOutUser(): Promise<{ error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return {};
  const { error } = await supabase.auth.signOut();
  return error ? { error: error.message } : {};
}

export async function fetchProfilePreferences(
  userId: string
): Promise<{ preferredCurrency: CurrencyCode; language: string } | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('preferred_currency, language')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as {
    preferred_currency?: CurrencyCode;
    language?: string;
  };
  return {
    preferredCurrency: row.preferred_currency ?? 'USD',
    language: row.language ?? 'en',
  };
}

export async function updateProfilePreferences(
  userId: string,
  updates: { preferredCurrency?: CurrencyCode; language?: string }
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const patch: Record<string, string> = {};
  if (updates.preferredCurrency) {
    patch.preferred_currency = updates.preferredCurrency;
  }
  if (updates.language) {
    patch.language = updates.language;
  }
  if (Object.keys(patch).length === 0) return;
  await supabase.from('profiles').update(patch).eq('id', userId);
}
