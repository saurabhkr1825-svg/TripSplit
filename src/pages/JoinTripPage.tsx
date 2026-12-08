import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  KeyRound,
  Loader2,
  MapPin,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TripInvitePreview } from '../types';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const JoinTripPage: React.FC = () => {
  const { code: urlCode } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const { previewTripInvite, joinTripByCode } = useApp();

  const [code, setCode] = useState(urlCode ?? '');
  const [preview, setPreview] = useState<TripInvitePreview | null>(null);
  const [validating, setValidating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const validateCode = async (targetCode: string) => {
    const clean = targetCode.trim();
    if (!clean) {
      setPreview(null);
      return;
    }
    setValidating(true);
    setError('');
    try {
      const result = await previewTripInvite(clean);
      setPreview(result);
      if (result && !result.valid && !result.alreadyMember && result.errorReason) {
        setError(result.errorReason);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to validate invite code.'
      );
    } finally {
      setValidating(false);
    }
  };

  useEffect(() => {
    if (urlCode) {
      setCode(urlCode);
      void validateCode(urlCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlCode]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError('Please enter a trip invite code.');
      return;
    }
    if (preview && !preview.valid && !preview.alreadyMember) {
      setError(preview.errorReason ?? 'This invite cannot be redeemed.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const tripId = await joinTripByCode(code.trim());
      navigate(`/trips/${encodeURIComponent(tripId)}`, { replace: true });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to join trip with this code.'
      );
    } finally {
      setLoading(false);
    }
  };

  const canJoin =
    Boolean(code.trim()) &&
    !validating &&
    (!preview || preview.valid) &&
    !preview?.alreadyMember;

  return (
    <div className="max-w-lg mx-auto py-8 animate-fade-in">
      <button
        type="button"
        onClick={() => navigate('/trips')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A] mb-4 cursor-pointer"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to My Trips
      </button>

      <Card className="p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#EDF2FF] text-[#3B5BDB] flex items-center justify-center">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-[#0F172A]">
              Join a Collaborative Trip
            </h2>
            <p className="text-xs text-[#64748B]">
              Review invitation details and enter your collaborative itinerary workspace.
            </p>
          </div>
        </div>

        <form onSubmit={handleJoin} className="space-y-4">
          <div>
            <label
              htmlFor="invite-code"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Invite Code
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="invite-code"
                  type="text"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase());
                    setPreview(null);
                    setError('');
                  }}
                  placeholder="TS-AB12CD34"
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E2E8F0] font-mono text-sm uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void validateCode(code)}
                disabled={validating || !code.trim()}
              >
                {validating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  'Check Code'
                )}
              </Button>
            </div>
          </div>

          {validating && (
            <div
              role="status"
              className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 flex items-center gap-2.5 text-xs text-[#64748B]"
            >
              <Loader2 className="h-4 w-4 animate-spin text-[#3B5BDB]" />
              <span>Validating invitation and loading trip details…</span>
            </div>
          )}

          {!validating && preview && preview.tripTitle && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    {preview.tripTitle}
                  </h3>
                  {preview.tripRegion && (
                    <p className="text-xs text-[#64748B] flex items-center gap-1 mt-0.5">
                      <MapPin className="h-3 w-3" />
                      {preview.tripRegion}
                      {preview.tripBaseCurrency
                        ? ` · Base: ${preview.tripBaseCurrency}`
                        : ''}
                    </p>
                  )}
                </div>

                <Badge
                  variant={
                    preview.alreadyMember
                      ? 'indigo'
                      : preview.valid
                      ? 'emerald'
                      : 'rose'
                  }
                >
                  {preview.alreadyMember
                    ? 'Already Member'
                    : preview.status === 'active'
                    ? 'Valid Invite'
                    : preview.status === 'exhausted'
                    ? 'Limit Reached'
                    : preview.status.toUpperCase()}
                </Badge>
              </div>

              <div className="flex items-center gap-4 flex-wrap text-[11px] text-[#475569]">
                {preview.tripStartDate && preview.tripEndDate && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Calendar className="h-3 w-3 text-[#64748B]" />
                    {preview.tripStartDate} → {preview.tripEndDate}
                  </span>
                )}
                {preview.inviterName && (
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3 w-3 text-[#3B5BDB]" />
                    Invited by {preview.inviterName} as{' '}
                    <strong className="capitalize">
                      {preview.role ?? 'member'}
                    </strong>
                  </span>
                )}
              </div>

              {preview.expiresAt && (
                <p className="text-[11px] text-[#64748B]">
                  Expires {new Date(preview.expiresAt).toLocaleDateString()}
                  {preview.maxUses
                    ? ` · Uses: ${preview.useCount ?? 0} / ${preview.maxUses}`
                    : ''}
                </p>
              )}
            </div>
          )}

          {!validating && preview?.alreadyMember && preview.tripId && (
            <div className="space-y-3">
              <div
                role="status"
                className="rounded-xl bg-[#ECFDF5] border border-[#D1FAE5] px-3.5 py-2.5 text-xs font-medium text-[#059669] flex items-center gap-2"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>You are already an active member of this trip.</span>
              </div>
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                onClick={() =>
                  navigate(`/trips/${encodeURIComponent(preview.tripId!)}`, {
                    replace: true,
                  })
                }
              >
                Open Trip Workspace
              </Button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FFF1F2] border border-[#FFE4E6] px-3.5 py-2.5 text-xs font-medium text-[#E11D48] flex items-center gap-2"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!preview?.alreadyMember && (
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              disabled={loading || !canJoin}
            >
              {loading ? 'Joining trip…' : 'Accept & Join Trip'}
            </Button>
          )}
        </form>
      </Card>
    </div>
  );
};
