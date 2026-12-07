import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Compass, Link2, Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const JoinTripPage: React.FC = () => {
  const { code: routeCode } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const { joinTripByCode } = useApp();

  const [code, setCode] = useState(routeCode ?? '');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim();
    if (!cleaned) {
      setError('Enter an invite code to join a trip.');
      return;
    }

    setJoining(true);
    setError(null);
    try {
      const tripId = await joinTripByCode(cleaned);
      navigate(`/trips/${encodeURIComponent(tripId)}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to accept invite code.'
      );
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="min-h-[60vh] flex items-center justify-center py-8 animate-fade-in">
      <Card className="w-full max-w-md p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-[#EDF2FF] text-[#3B5BDB] flex items-center justify-center shrink-0">
            <Link2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-[#0F172A]">
              Join a Collaborative Trip
            </h2>
            <p className="text-xs text-[#64748B]">
              Enter a TripSplit invite code to access the itinerary and shared expenses.
            </p>
          </div>
        </div>

        <form onSubmit={handleJoin} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FFF1F2] border border-[#FFE4E6] px-3.5 py-2.5 text-xs font-medium text-[#E11D48]"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="join-invite-code"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Invite Code
            </label>
            <input
              id="join-invite-code"
              type="text"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setError(null);
              }}
              placeholder="e.g. TS-AB12CD"
              className="w-full h-11 px-3.5 rounded-xl border border-[#E2E8F0] font-mono text-sm uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            disabled={joining}
          >
            {joining ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Joining Trip…
              </>
            ) : (
              <>
                Join Trip Workspace
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
        </form>

        <div className="pt-2 border-t border-[#F1F5F9] text-center">
          <button
            type="button"
            onClick={() => navigate('/trips')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5" />
            Back to My Trips
          </button>
        </div>
      </Card>
    </div>
  );
};
