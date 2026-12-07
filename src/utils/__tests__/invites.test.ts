import { describe, expect, it } from 'vitest';
import {
  buildInviteShareUrl,
  buildWhatsAppShareUrl,
  generateSecureInviteCode,
  getInviteStatus,
} from '../invites';

describe('invitation utilities', () => {
  it('generates cryptographically random TS-XXXXXXXX codes with unambiguous charset', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const code = generateSecureInviteCode(8);
      expect(code).toMatch(/^TS-[A-HJ-NP-Z2-9]{8}$/);
      seen.add(code);
    }
    expect(seen.size).toBe(25);
  });

  it('derives accurate invite lifecycle statuses for active, expired, revoked, and exhausted invites', () => {
    const future = new Date(Date.now() + 86400_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();

    expect(
      getInviteStatus({
        revokedAt: null,
        expiresAt: future,
        maxUses: 5,
        useCount: 2,
      })
    ).toBe('active');

    expect(
      getInviteStatus({
        revokedAt: new Date().toISOString(),
        expiresAt: future,
        maxUses: 5,
        useCount: 0,
      })
    ).toBe('revoked');

    expect(
      getInviteStatus({
        revokedAt: null,
        expiresAt: past,
        maxUses: null,
        useCount: 0,
      })
    ).toBe('expired');

    expect(
      getInviteStatus({
        revokedAt: null,
        expiresAt: future,
        maxUses: 3,
        useCount: 3,
      })
    ).toBe('exhausted');
  });

  it('builds dynamic origin invite URLs without hardcoding localhost and formats WhatsApp links', () => {
    const shareUrl = buildInviteShareUrl(
      'ts-ab12cd34',
      'https://tripsplit.example.com/'
    );
    expect(shareUrl).toBe('https://tripsplit.example.com/join/TS-AB12CD34');
    expect(shareUrl).not.toContain('localhost');

    const wa = buildWhatsAppShareUrl({
      tripTitle: 'Kyoto Autumn',
      code: 'TS-AB12CD34',
      url: shareUrl,
      inviterName: 'Elena Vance',
    });
    expect(wa.startsWith('https://wa.me/?text=')).toBe(true);
    const decoded = decodeURIComponent(wa.replace('https://wa.me/?text=', ''));
    expect(decoded).toContain('Kyoto Autumn');
    expect(decoded).toContain('TS-AB12CD34');
    expect(decoded).toContain(shareUrl);
  });
});
