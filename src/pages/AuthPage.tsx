import React, { useState } from 'react';
import { Lock, Mail, User } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TripSplitLogo } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const AuthPage: React.FC<{ mode: 'login' | 'register' }> = ({ mode }) => {
  const { setActiveNav, pushToast } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const isRegister = mode === 'register';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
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

    pushToast({
      type: 'success',
      title: isRegister ? 'Account ready' : 'Signed in to TripSplit',
      description: `Welcome, ${name.trim() || email.split('@')[0]}.`,
    });
    setActiveNav('dashboard');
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

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FFF1F2] border border-[#FFE4E6] px-3 py-2 text-xs font-medium text-[#E11D48]"
            >
              {error}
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
                <User className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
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
              <Mail className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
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
              <Lock className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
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

          <Button type="submit" variant="primary" size="lg" fullWidth>
            {isRegister ? 'Create Account' : 'Sign In'}
          </Button>
        </form>

        <div className="text-center text-xs text-[#64748B] pt-2 border-t border-[#F1F5F9]">
          {isRegister ? (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => setActiveNav('login')}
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
                onClick={() => setActiveNav('register')}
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
