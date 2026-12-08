import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  KeyRound,
  Link2,
  MessageCircle,
  Share2,
  Shield,
  ShieldOff,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatUserFriendlySupabaseError } from '../../lib/supabase';
import {
  InviteStatus,
  Trip,
  TripMemberRole,
  TripMemberStatus,
} from '../../types';
import {
  buildInviteShareUrl,
  buildWhatsAppShareUrl,
  getInviteStatus,
} from '../../utils/invites';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface TripMembersModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
}

const INVITE_STATUS_BADGE: Record<
  Exclude<InviteStatus, 'invalid'>,
  { label: string; variant: 'emerald' | 'amber' | 'rose' | 'neutral' }
> = {
  active: { label: 'Active', variant: 'emerald' },
  expired: { label: 'Expired', variant: 'amber' },
  revoked: { label: 'Revoked', variant: 'rose' },
  exhausted: { label: 'Limit Reached', variant: 'neutral' },
};

export const TripMembersModal: React.FC<TripMembersModalProps> = ({
  open,
  onClose,
  trip,
}) => {
  const {
    members,
    invites,
    currentUser,
    isCurrentUserTripAdmin,
    loadTripInvites,
    createTripInvite,
    revokeTripInvite,
    updateTripMemberRole,
    updateTripMemberStatus,
    removeTripMember,
    showConfirm,
    pushToast,
  } = useApp();

  const isAdmin = isCurrentUserTripAdmin(trip);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState<number>(7);
  const [maxUses, setMaxUses] = useState<string>('unlimited');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedMode, setCopiedMode] = useState<'link' | 'code' | null>(null);
  const [loadingInvites, setLoadingInvites] = useState(false);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    if (!open || !isAdmin) return;
    setLoadingInvites(true);
    void loadTripInvites(trip.id).finally(() => setLoadingInvites(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trip.id, isAdmin]);

  const memberships = trip.tripMembers ?? [];
  const tripInvites = invites.filter((i) => i.tripId === trip.id);

  const handleGenerateInvite = async () => {
    setCreatingInvite(true);
    try {
      await createTripInvite(trip.id, {
        role: 'member',
        expiresInDays,
        maxUses: maxUses === 'unlimited' ? null : Number(maxUses),
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Unable to create invite',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCopyText = async (
    value: string,
    inviteId: string,
    mode: 'link' | 'code'
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(inviteId);
      setCopiedMode(mode);
      setTimeout(() => {
        setCopiedId(null);
        setCopiedMode(null);
      }, 2000);
      pushToast({
        type: 'success',
        title: mode === 'link' ? 'Invitation link copied' : 'Join code copied',
        description: value,
      });
    } catch {
      pushToast({
        type: 'info',
        title: mode === 'link' ? 'Invite Link' : 'Join Code',
        description: value,
      });
    }
  };

  const handleNativeShare = async (code: string, shareUrl: string) => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: `Join "${trip.title}" on TripSplit`,
        text: `${currentUser.name} invited you to collaborate on "${trip.title}" (${trip.region}). Join code: ${code}`,
        url: shareUrl,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      pushToast({
        type: 'error',
        title: 'Share sheet unavailable',
        description: 'Copy the invitation link instead.',
      });
    }
  };

  const handleRoleChange = async (memberId: string, role: TripMemberRole) => {
    try {
      await updateTripMemberRole(trip.id, memberId, role);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Permission denied',
        description: err instanceof Error ? err.message : 'Only admins can update roles.',
      });
    }
  };

  const handleStatusToggle = async (
    memberId: string,
    currentStatus: TripMemberStatus
  ) => {
    const nextStatus: TripMemberStatus =
      currentStatus === 'active' ? 'departed' : 'active';
    try {
      await updateTripMemberStatus(trip.id, memberId, nextStatus);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Permission denied',
        description: err instanceof Error ? err.message : 'Only admins can update status.',
      });
    }
  };

  const handleRemoveMember = (memberId: string, memberName: string) => {
    showConfirm({
      title: `Remove ${memberName}?`,
      description: `Remove ${memberName} from "${trip.title}"? Historical expenses and settlements remain preserved.`,
      confirmLabel: 'Remove Member',
      variant: 'danger',
      onConfirm: () => {
        void removeTripMember(trip.id, memberId).catch((err) => {
          pushToast({
            type: 'error',
            title: 'Cannot remove member',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      },
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Members & Invites"
      subtitle={`${trip.title} · ${memberships.filter((m) => m.status === 'active').length} active travelers`}
      maxWidth="lg"
    >
      <div className="space-y-6">
        {/* Invite Link Management (Admins only) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h4 className="text-sm font-bold text-[#0F172A]">
                Share Trip Invite
              </h4>
              <p className="text-xs text-[#64748B]">
                {isAdmin
                  ? 'Generate secure links or join codes so friends can collaborate.'
                  : 'Only trip admins can generate or manage invitation links.'}
              </p>
            </div>
          </div>

          {isAdmin && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 flex flex-col sm:flex-row sm:items-end gap-2.5">
              <div className="flex-1 min-w-[120px]">
                <label
                  htmlFor="invite-expiry"
                  className="block text-[11px] font-semibold text-[#475569] mb-1"
                >
                  Expires In
                </label>
                <select
                  id="invite-expiry"
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A]"
                >
                  <option value={1}>24 hours</option>
                  <option value={7}>7 days</option>
                  <option value={30}>30 days</option>
                </select>
              </div>

              <div className="flex-1 min-w-[130px]">
                <label
                  htmlFor="invite-max-uses"
                  className="block text-[11px] font-semibold text-[#475569] mb-1"
                >
                  Usage Limit
                </label>
                <select
                  id="invite-max-uses"
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A]"
                >
                  <option value="unlimited">Unlimited uses</option>
                  <option value="1">1 use (Single guest)</option>
                  <option value="5">Up to 5 guests</option>
                  <option value="10">Up to 10 guests</option>
                </select>
              </div>

              <Button
                variant="primary"
                size="sm"
                onClick={handleGenerateInvite}
                disabled={creatingInvite}
                className="shrink-0 h-9"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {creatingInvite ? 'Generating…' : 'Generate Invite Link'}
              </Button>
            </div>
          )}

          {isAdmin && (
            <div className="space-y-2.5">
              {loadingInvites ? (
                <p className="text-xs text-[#64748B]">Loading invite links…</p>
              ) : tripInvites.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
                  No invitations generated yet. Create one above to invite friends to this trip.
                </div>
              ) : (
                tripInvites.map((inv) => {
                  const status = getInviteStatus(inv);
                  const statusMeta = INVITE_STATUS_BADGE[status];
                  const isInviteActive = status === 'active';
                  const shareUrl = buildInviteShareUrl(inv.code);
                  const whatsappUrl = buildWhatsAppShareUrl({
                    tripTitle: trip.title,
                    code: inv.code,
                    url: shareUrl,
                    inviterName: currentUser.name,
                  });
                  const linkCopied =
                    copiedId === inv.id && copiedMode === 'link';
                  const codeCopied =
                    copiedId === inv.id && copiedMode === 'code';

                  return (
                    <div
                      key={inv.id}
                      className={`rounded-xl border p-3 space-y-2.5 ${
                        isInviteActive
                          ? 'border-[#E2E8F0] bg-white'
                          : 'border-[#F1F5F9] bg-[#F8FAFC] opacity-85'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold text-[#0F172A] tracking-wide">
                              {inv.code}
                            </span>
                            <Badge variant={statusMeta.variant}>
                              {statusMeta.label}
                            </Badge>
                            <Badge variant="neutral" className="capitalize">
                              {inv.role}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-3 flex-wrap text-[11px] text-[#64748B]">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              Expires{' '}
                              {new Date(inv.expiresAt).toLocaleDateString()}
                            </span>
                            <span>
                              Uses: {inv.useCount} / {inv.maxUses ?? '∞'}
                            </span>
                          </div>
                        </div>

                        {isInviteActive && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              void revokeTripInvite(inv.id).catch((err) => {
                                pushToast({
                                  type: 'error',
                                  title: 'Could not revoke invite',
                                  description: formatUserFriendlySupabaseError(
                                    err,
                                    'Permission denied.'
                                  ),
                                });
                              });
                            }}
                            className="text-[#E11D48] hover:bg-[#FFF1F2]"
                          >
                            <ShieldOff className="h-3.5 w-3.5" />
                            Revoke
                          </Button>
                        )}
                      </div>

                      {isInviteActive && (
                        <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-[#F1F5F9]">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              void handleCopyText(shareUrl, inv.id, 'link')
                            }
                          >
                            {linkCopied ? (
                              <Check className="h-3.5 w-3.5 text-[#059669]" />
                            ) : (
                              <Link2 className="h-3.5 w-3.5" />
                            )}
                            {linkCopied ? 'Copied Link' : 'Copy Link'}
                          </Button>

                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              void handleCopyText(inv.code, inv.id, 'code')
                            }
                          >
                            {codeCopied ? (
                              <Check className="h-3.5 w-3.5 text-[#059669]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {codeCopied ? 'Copied Code' : 'Copy Code'}
                          </Button>

                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] text-xs font-semibold text-[#047857] transition-colors"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp
                          </a>

                          {canNativeShare && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                void handleNativeShare(inv.code, shareUrl)
                              }
                            >
                              <Share2 className="h-3.5 w-3.5" />
                              Share
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* Member Role & Participation Status */}
        <section className="space-y-3 pt-4 border-t border-[#F1F5F9]">
          <h4 className="text-sm font-bold text-[#0F172A]">
            Trip Collaborators
          </h4>

          <div className="divide-y divide-[#F1F5F9] rounded-xl border border-[#E2E8F0] overflow-hidden">
            {memberships.map((tm) => {
              const m = members.find((mem) => mem.id === tm.memberId);
              if (!m) return null;
              const isCreator = trip.createdBy === m.id;
              const isSelf = m.id === currentUser.id;
              const activeAdminCount = memberships.filter(
                (x) => x.role === 'admin' && x.status === 'active'
              ).length;
              const isSoleActiveAdmin =
                tm.role === 'admin' &&
                tm.status === 'active' &&
                activeAdminCount <= 1;

              return (
                <div
                  key={tm.memberId}
                  className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-3 flex-wrap"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar member={m} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-[#0F172A] truncate">
                          {m.name}
                        </span>
                        {isCreator && (
                          <Badge variant="indigo">
                            <KeyRound className="h-2.5 w-2.5" />
                            Creator
                          </Badge>
                        )}
                        {tm.status !== 'active' && (
                          <Badge variant="amber" className="capitalize">
                            {tm.status}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-[#64748B] truncate">
                        {m.email}
                      </p>
                    </div>
                  </div>

                  {isAdmin && !isCreator ? (
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Role for ${m.name}`}
                        value={tm.role}
                        disabled={isSelf && isSoleActiveAdmin}
                        onChange={(e) =>
                          void handleRoleChange(
                            m.id,
                            e.target.value as TripMemberRole
                          )
                        }
                        className="h-8 px-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold bg-white disabled:opacity-60"
                      >
                        <option value="admin">Admin</option>
                        <option value="member">Member</option>
                      </select>

                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isSelf && isSoleActiveAdmin}
                        onClick={() => void handleStatusToggle(m.id, tm.status)}
                        title={
                          tm.status === 'active'
                            ? 'Exclude from new splits while keeping ledger history'
                            : 'Restore active participation'
                        }
                      >
                        {tm.status === 'active' ? (
                          <>
                            <UserMinus className="h-3.5 w-3.5 text-[#D97706]" />
                            Departed
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5 text-[#059669]" />
                            Reactivate
                          </>
                        )}
                      </Button>

                      {!isSelf && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveMember(m.id, m.name)}
                          aria-label={`Remove ${m.name}`}
                          className="text-[#E11D48] hover:bg-[#FFF1F2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ) : (
                    <Badge variant={tm.role === 'admin' ? 'indigo' : 'neutral'}>
                      <Shield className="h-3 w-3" />
                      {tm.role === 'admin' ? 'Admin' : 'Member'}
                    </Badge>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </Modal>
  );
};
