import { InviteStatus, TripInvite } from '../types';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (bitmask 31)

/**
 * Generates an unbiased, cryptographically random trip join code (`TS-XXXXXXXX`).
 */
export function generateSecureInviteCode(length = 8): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  const token = Array.from(bytes)
    .map((b) => INVITE_ALPHABET[b & 31])
    .join('');
  return `TS-${token}`;
}

/**
 * Computes the effective lifecycle status of a trip invite record.
 */
export function getInviteStatus(
  invite: Pick<TripInvite, 'revokedAt' | 'expiresAt' | 'maxUses' | 'useCount'>,
  nowMs: number = Date.now()
): Exclude<InviteStatus, 'invalid'> {
  if (invite.revokedAt) return 'revoked';
  if (new Date(invite.expiresAt).getTime() <= nowMs) return 'expired';
  if (
    invite.maxUses !== null &&
    invite.maxUses !== undefined &&
    invite.useCount >= invite.maxUses
  ) {
    return 'exhausted';
  }
  return 'active';
}

/**
 * Builds the recipient invitation URL dynamically from the current runtime origin.
 */
export function buildInviteShareUrl(code: string, origin?: string): string {
  const cleanCode = code.trim().toUpperCase();
  const base =
    origin ??
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '');
  return `${base.replace(/\/+$/, '')}/join/${encodeURIComponent(cleanCode)}`;
}

/**
 * Builds a WhatsApp share deep link with trip invitation context.
 */
export function buildWhatsAppShareUrl(opts: {
  tripTitle: string;
  code: string;
  url: string;
  inviterName?: string;
}): string {
  const hostText = opts.inviterName
    ? `${opts.inviterName} invited you to join`
    : 'Join';
  const text = `${hostText} "${opts.tripTitle}" on TripSplit!\n\nAccept invite: ${opts.url}\nJoin code: ${opts.code}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
