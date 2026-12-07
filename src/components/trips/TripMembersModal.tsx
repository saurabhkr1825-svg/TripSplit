import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  Trip,
  TripInvite,
  TripMemberRole,
  TripMemberStatus,
} from '../../types';
import { getMemberById } from '../../utils/settlements';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface TripMembersModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
}

export const TripMembersModal: React.FC<TripMembersModalProps> = ({
  open,
  onClose,
  trip,
}) => {
  const {
    members,
    currentUserId,
    isCurrentUserTripAdmin,
    loadTripInvites,
    createTripInvite,
    revokeTripInvite,
    updateTripMemberRole,
    updateTripMemberStatus,
    pushToast,
  } = useApp();

  const isAdmin = isCurrentUserTripAdmin(trip);
  const [tripInvites, setTripInvites] = useState<TripInvite[]>([]);
  const [inviteRole, setInviteRole] = useState<TripMemberRole>('member');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !isAdmin) return;
    let active = true;
    setError(null);
    void loadTripInvites(trip.id)
      .then((rows) => {
        if (active) setTripInvites(rows);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load invites');
        }
      });
    return () => {
      active = false;
    };
  }, [open, trip.id, isAdmin, loadTripInvites]);

  const memberships =
    trip.tripMembers && trip.tripMembers.length > 0
      ? trip.tripMembers
      : trip.memberIds.map((memberId) => ({
          id: `tm-${trip.id}-${memberId}`,
          tripId: trip.id,
          memberId,
          role: (memberId === trip.createdBy ? 'admin' : 'member') as TripMemberRole,
          status: 'active' as TripMemberStatus,
          joinedAt: `${trip.startDate}T00:00:00Z`,
          leftAt: null,
        }));

  const handleCreateInvite = async () => {
    setCreatingInvite(true);
    setError(null);
    try {
      const created = await createTripInvite(trip.id, {
        role: inviteRole,
        expiresInDays: 7,
      });
      setTripInvites((prev) => [created, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create invite');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCopyInvite = async (code: string) => {
    const url = `${window.location.origin}/join/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(code);
      pushToast({
        type: 'info',
        title: 'Invite link copied',
        description: url,
      });
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      pushToast({
        type: 'info',
        title: `Invite code: ${code}`,
        description: `Share link: ${url}`,
      });
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    try {
      await revokeTripInvite(inviteId);
      setTripInvites((prev) =>
        prev.map((i) =>
          i.id === inviteId
            ? { ...i, revokedAt: new Date().toISOString() }
            : i
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke invite');
    }
  };

  const activeInvites = tripInvites.filter(
    (inv) =>
      !inv.revokedAt && new Date(inv.expiresAt).getTime() > Date.now()
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Trip Members & Invites"
      subtitle={`Manage roles, join/departure dates, and invite links for ${trip.title}`}
      maxWidth="lg"
    >
      <div className="space-y-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-[#FFF1F2] border border-[#FFE4E6] px-3.5 py-2.5 text-xs font-medium text-[#E11D48]"
          >
            {error}
          </div>
        )}

        {/* Member Roster */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Travelers ({memberships.length})
            </h3>
            {!isAdmin && (
              <span className="text-[11px] text-[#64748B]">
                Only trip admins can manage roles &amp; invites
              </span>
            )}
          </div>

          <div className="divide-y divide-[#F1F5F9] rounded-xl border border-[#E2E8F0] bg-white">
            {memberships.map((tm) => {
              const member = getMemberById(members, tm.memberId);
              if (!member) return null;
              const isMe = member.id === currentUserId;
              const joinedLabel = tm.joinedAt.slice(0, 10);
              const leftLabel = tm.leftAt ? tm.leftAt.slice(0, 10) : null;

              return (
                <div
                  key={tm.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar member={member} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-[#0F172A] truncate">
                          {member.name}
                        </span>
                        {isMe && <Badge variant="indigo">You</Badge>}
                        <Badge
                          variant={tm.role === 'admin' ? 'indigo' : 'neutral'}
                        >
                          {tm.role === 'admin' ? 'Admin' : 'Member'}
                        </Badge>
                        <Badge
                          variant={
                            tm.status === 'active'
                              ? 'emerald'
                              : tm.status === 'departed'
                              ? 'amber'
                              : 'neutral'
                          }
                        >
                          {tm.status}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                        {member.email} · Joined {joinedLabel}
                        {leftLabel ? ` · Left ${leftLabel}` : ''}
                      </p>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <select
                        aria-label={`Role for ${member.name}`}
                        value={tm.role}
                        disabled={isMe && memberships.filter((m) => m.role === 'admin' && m.status === 'active').length <= 1}
                        onChange={(e) =>
                          void updateTripMemberRole(
                            trip.id,
                            member.id,
                            e.target.value as TripMemberRole
                          )
                        }
                        className="h-8 px-2 rounded-lg border border-[#E2E8F0] bg-white text-xs text-[#334155]"
                      >
                        <option value="admin">Admin</option>
                        <option value="member">Member</option>
                      </select>

                      {tm.status === 'active' ? (
                        <>
                          <button
                            type="button"
                            disabled={isMe}
                            onClick={() =>
                              void updateTripMemberStatus(
                                trip.id,
                                member.id,
                                'departed'
                              )
                            }
                            aria-label={`Mark ${member.name} departed`}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#FFFBEB] text-xs font-medium text-[#D97706] disabled:opacity-40 cursor-pointer"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                            Departed
                          </button>
                          <button
                            type="button"
                            disabled={isMe}
                            onClick={() =>
                              void updateTripMemberStatus(
                                trip.id,
                                member.id,
                                'inactive'
                              )
                            }
                            aria-label={`Mark ${member.name} inactive`}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#64748B] disabled:opacity-40 cursor-pointer"
                          >
                            Inactive
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void updateTripMemberStatus(
                              trip.id,
                              member.id,
                              'active'
                            )
                          }
                          aria-label={`Reactivate ${member.name}`}
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#D1FAE5] bg-[#ECFDF5] hover:bg-[#D1FAE5] text-xs font-semibold text-[#059669] cursor-pointer"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Reactivate
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Shareable Invites (Admin Only) */}
        {isAdmin && (
          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                  <Link2 className="h-3.5 w-3.5 text-[#3B5BDB]" />
                  Shareable Invite Links
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  New members join with today&apos;s timestamp and are protected from pre-join expenses.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Invite role"
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value as TripMemberRole)
                  }
                  className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                >
                  <option value="member">Role: Member</option>
                  <option value="admin">Role: Admin</option>
                </select>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={creatingInvite}
                  onClick={() => void handleCreateInvite()}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {creatingInvite ? 'Creating…' : 'Create Invite'}
                </Button>
              </div>
            </div>

            {activeInvites.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                No active invite links yet. Create one to invite collaborators.
              </p>
            ) : (
              <div className="space-y-2">
                {activeInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-2 bg-white border border-[#E2E8F0] rounded-xl px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <code className="text-xs font-bold font-mono text-[#3B5BDB]">
                          {inv.code}
                        </code>
                        <Badge variant="neutral">
                          <Shield className="h-3 w-3" />
                          {inv.role}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-[#64748B] truncate">
                        Expires {inv.expiresAt.slice(0, 10)} · Uses:{' '}
                        {inv.useCount}
                        {inv.maxUses ? `/${inv.maxUses}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleCopyInvite(inv.code)}
                      >
                        {copiedCode === inv.code ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#059669]" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy Link
                          </>
                        )}
                      </Button>
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv.id)}
                        aria-label={`Revoke invite ${inv.code}`}
                        className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#FFF1F2] hover:text-[#E11D48] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
