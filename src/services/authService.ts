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

export async function ensureProfileForUser(user: User): Promise<Member | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data: existing, error: fetchErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (existing && !fetchErr) {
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
    return {
      id: user.id,
      name: displayName,
      shortName: meta.shortName,
      email: user.email ?? '',
      avatarColor: meta.avatarColor,
      avatarText: meta.avatarText,
      role: 'Member',
    };
  }

  return mapProfileToMember(inserted as DbProfileRow);
}

export async function signUpWithEmail(
  name: string,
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

  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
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
    const profile = await ensureProfileForUser(user);
    return { user, session, profile, requiresEmailConfirmation: false };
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
  const profile = user ? await ensureProfileForUser(user) : null;
  return { user, session, profile };
}

export async function signOutUser(): Promise<{ error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return {};
  const { error } = await supabase.auth.signOut();
  return error ? { error: error.message } : {};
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
