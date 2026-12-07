import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  EmailConfirmationResult,
  verifyEmailConfirmationCallback,
} from '../services/authService';
import { TripSplitLogo } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

const inFlightVerifications = new Map<string, Promise<EmailConfirmationResult>>();

export const AuthCallbackPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { completeAuthSession, pushToast } = useApp();

  const [status, setStatus] = useState<'verifying' | 'success' | 'error'>(
    'verifying'
  );
  const [result, setResult] = useState<EmailConfirmationResult | null>(null);

  useEffect(() => {
    let active = true;
    const key = `${location.search}|${location.hash}`;
    let promise = inFlightVerifications.get(key);
    if (!promise) {
      promise = verifyEmailConfirmationCallback(
        location.search,
        location.hash
      ).finally(() => {
        setTimeout(() => {
          inFlightVerifications.delete(key);
        }, 50);
      });
      inFlightVerifications.set(key, promise);
    }

    void promise.then(async (res) => {
      if (!active) return;
      setResult(res);

      if (res.verified && res.user) {
        await completeAuthSession(res.user);
        if (!active) return;
        setStatus('success');
        pushToast({
          type: 'success',
          title: 'Email confirmed',
          description: res.profile?.name ?? res.user.email ?? 'Signed in.',
        });
      } else {
        setStatus('error');
      }
    });

    return () => {
      active = false;
    };
  }, [location.search, location.hash, completeAuthSession, pushToast]);

  const nextPath = result?.nextPath ?? '/';
  const loginTarget =
    nextPath !== '/'
      ? `/login?redirect=${encodeURIComponent(nextPath)}`
      : '/login';

  return (
    <div className="min-h-[70vh] flex items-center justify-center py-6 animate-fade-in">
      <Card className="w-full max-w-md p-6 sm:p-8 space-y-5 text-center">
        <div className="flex flex-col items-center space-y-2">
          <TripSplitLogo />
          <h2 className="text-xl font-extrabold text-[#0F172A] pt-1">
            {status === 'verifying'
              ? 'Verifying your email…'
              : status === 'success'
              ? 'Email Confirmed'
              : 'Verification Failed'}
          </h2>
        </div>

        {status === 'verifying' && (
          <div
            role="status"
            className="flex flex-col items-center gap-3 py-4 text-xs text-[#64748B]"
          >
            <Loader2 className="h-6 w-6 animate-spin text-[#3B5BDB]" />
            <p>Confirming your session with Supabase Auth…</p>
          </div>
        )}

        {status === 'success' && result && (
          <div className="space-y-4">
            <div
              role="status"
              className="rounded-xl bg-[#ECFDF5] border border-[#D1FAE5] px-4 py-3 text-xs font-medium text-[#059669] flex items-start gap-2.5 text-left"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{result.message}</span>
            </div>
            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => navigate(nextPath, { replace: true })}
            >
              {nextPath !== '/'
                ? 'Continue to Destination'
                : 'Continue to TripSplit'}
            </Button>
          </div>
        )}

        {status === 'error' && (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-xl bg-[#FFF1F2] border border-[#FFE4E6] px-4 py-3 text-xs font-medium text-[#E11D48] flex items-start gap-2.5 text-left"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                {result?.error ??
                  'Unable to verify email confirmation. Please try signing in again.'}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <Button
                variant="primary"
                fullWidth
                onClick={() => navigate(loginTarget, { replace: true })}
              >
                Back to Sign In
              </Button>
              <Button
                variant="secondary"
                fullWidth
                onClick={() =>
                  navigate(
                    nextPath !== '/'
                      ? `/register?redirect=${encodeURIComponent(nextPath)}`
                      : '/register',
                    { replace: true }
                  )
                }
              >
                Create Account
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};
