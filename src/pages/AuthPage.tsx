import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2, Lock, Mail, User } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { sanitizeNextPath } from '../services/authService';
import { TripSplitLogo } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const AuthPage: React.FC<{ mode: 'login' | 'register' }> = ({ mode }) => {
  const {
    isDemoMode,
    isAuthenticated,
    authLoading,
    signIn,
    signUp,
    pushToast,
  } = useApp();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmationNotice, setConfirmationNotice] = useState('');

  const isRegister = mode === 'register';
  const redirectTarget = sanitizeNextPath(searchParams.get('redirect'));

  useEffect(() => {
    setError('');
    setConfirmationNotice('');
  }, [mode]);

  if (!isDemoMode && authLoading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center py-6 animate-fade-in">
        <Card className="w-full max-w-md p-8 flex flex-col items-center gap-3 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#3B5BDB]" />
          <p className="text-sm font-semibold text-[#0F172A]">
            Checking your session…
          </p>
          <p className="text-xs text-[#64748B]">
            Restoring TripSplit authentication state.
          </p>
        </Card>
      </div>
    );
  }

  if (!isDemoMode && !authLoading && isAuthenticated && !submitting) {
    return <Navigate to={redirectTarget} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmationNotice('');
    if (isRegister && !name.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (isDemoMode) {
      pushToast({
        type: 'success',
        title: isRegister ? 'Account ready (Local Demo)' : 'Signed in (Local Demo)',
        description: `Welcome, ${name.trim() || email.split('@')[0]}.`,
      });
      navigate(redirectTarget);
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = isRegister
        ? await signUp(name, email, password, redirectTarget)
        : await signIn(email, password);

      if (res.error) {
        setError(res.error);
        return;
      }

      if (res.requiresEmailConfirmation) {
        setConfirmationNotice(
          `Account created! Check ${email.trim()} to confirm your email, then sign in.`
        );
        return;
      }

      setSubmitting(false);
      pushToast({
        type: 'success',
        title: isRegister ? 'Welcome to TripSplit' : 'Signed in to TripSplit',
        description: res.profile?.name ?? email.trim(),
      });
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Authentication failed. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center py-6 animate-fade-in">
      <Card className="w-full max-w-md p-6 sm:p-8 space-y-5">
        <div className="flex flex-col items-center text-center space-y-2">
          <TripSplitLogo />
          <h2 className="text-xl font-extrabold text-[#0F172A] pt-1">
            {isRegister ? 'Create your TripSplit account' : 'Sign in to TripSplit'}
          </h2>
          <p className="text-xs text-[#64748B]">
            {isRegister
              ? 'Plan collaborative routes and split group travel expenses cleanly.'
              : 'Access your shared itineraries, maps, and group balances.'}
          </p>
        </div>

        {isDemoMode && (
          <div className="rounded-xl bg-[#F8FAFF] border border-[#DBE4FF] px-3 py-2 text-[11px] text-[#334155]">
            Running in <strong>Local Demo Mode</strong>. Configure{' '}
            <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> to enable cloud Supabase Auth.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FFF1F2] border border-[#FFE4E6] px-3 py-2 text-xs font-medium text-[#E11D48]"
            >
              {error}
            </div>
          )}

          {confirmationNotice && (
            <div
              role="status"
              className="rounded-xl bg-[#ECFDF5] border border-[#D1FAE5] px-3 py-2.5 text-xs font-medium text-[#059669] flex items-start gap-2"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{confirmationNotice}</span>
            </div>
          )}

          {isRegister && (
            <div>
              <label
                htmlFor="auth-name"
                className="block text-xs font-semibold text-[#334155] mb-1"
              >
                Full Name
              </label>
              <div className="relative">
                <User className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError('');
                  }}
                  placeholder="Alex Chen"
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-semibold text-[#334155] mb-1"
            >
              Email
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError('');
                }}
                placeholder="you@example.com"
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-semibold text-[#334155] mb-1"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                placeholder="••••••••"
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
            </div>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {isRegister ? 'Creating Account…' : 'Signing In…'}
              </>
            ) : isRegister ? (
              'Create Account'
            ) : (
              'Sign In'
            )}
          </Button>
        </form>

        <div className="text-center text-xs text-[#64748B] pt-2 border-t border-[#F1F5F9]">
          {isRegister ? (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => navigate(`/login${location.search}`)}
                className="font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
              >
                Sign in
              </button>
            </>
          ) : (
            <>
              New to TripSplit?{' '}
              <button
                type="button"
                onClick={() => navigate(`/register${location.search}`)}
                className="font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
              >
                Create an account
              </button>
            </>
          )}
        </div>
      </Card>
    </div>
  );
};
