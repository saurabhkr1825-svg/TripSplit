import React from 'react';
import { Keyboard, RotateCcw, ShieldCheck, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CurrencyCode } from '../types';
import { CURRENCY_META } from '../utils/currency';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const SettingsPage: React.FC = () => {
  const {
    members,
    currentUser,
    switchCurrentUser,
    preferredCurrency,
    setPreferredCurrency,
    resetDemoData,
    showConfirm,
  } = useApp();

  return (
    <div className="space-y-6 max-w-4xl animate-fade-in">
      <div>
        <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
          Workspace Settings
        </h2>
        <p className="text-sm text-[#64748B] mt-0.5">
          Manage your active traveler perspective, default display currency, and workspace data.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Currency & Preferences */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#3B5BDB]" />
            <h3 className="text-base font-bold text-[#0F172A]">
              Display &amp; Currency Preferences
            </h3>
          </div>

          <div>
            <label
              htmlFor="pref-currency"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Dashboard Normalized Currency
            </label>
            <select
              id="pref-currency"
              value={preferredCurrency}
              onChange={(e) =>
                setPreferredCurrency(e.target.value as CurrencyCode)
              }
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            >
              {Object.entries(CURRENCY_META).map(([code, meta]) => (
                <option key={code} value={code}>
                  {code} ({meta.symbol}) — {meta.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-[#64748B] mt-1.5">
              Used for global Dashboard KPIs and multi-trip Analytics totals.
            </p>
          </div>

          <div className="pt-3 border-t border-[#F1F5F9]">
            <h4 className="text-xs font-semibold text-[#334155] flex items-center gap-1.5 mb-2">
              <Keyboard className="h-3.5 w-3.5 text-[#64748B]" />
              Keyboard Shortcuts
            </h4>
            <div className="space-y-1.5 text-xs text-[#475569]">
              <div className="flex justify-between">
                <span>Open Quick Expense modal</span>
                <kbd className="px-2 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] font-mono text-[11px]">
                  E
                </kbd>
              </div>
              <div className="flex justify-between">
                <span>Close active dialog</span>
                <kbd className="px-2 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] font-mono text-[11px]">
                  Esc
                </kbd>
              </div>
            </div>
          </div>
        </Card>

        {/* Active Traveler Perspective */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#0D9488]" />
            <h3 className="text-base font-bold text-[#0F172A]">
              Collaborative Group Roster
            </h3>
          </div>
          <p className="text-xs text-[#64748B]">
            Switch active user to test how balances and settlement suggestions appear for each traveler.
          </p>

          <div className="space-y-2">
            {members.map((m) => {
              const active = m.id === currentUser.id;
              return (
                <div
                  key={m.id}
                  className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border ${
                    active
                      ? 'border-[#3B5BDB] bg-[#F8FAFF]'
                      : 'border-[#E2E8F0] bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar member={m} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F172A] truncate">
                        {m.name}
                      </p>
                      <p className="text-[11px] text-[#64748B] truncate">
                        {m.email}
                      </p>
                    </div>
                  </div>
                  {active ? (
                    <Badge variant="indigo">Active</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => switchCurrentUser(m.id)}
                    >
                      Switch
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold text-[#0F172A]">
            Restore Sample Trip Data
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Reset local browser edits back to the preloaded Amalfi, Tokyo, and Banff trips.
          </p>
        </div>
        <Button
          variant="danger"
          size="sm"
          onClick={() =>
            showConfirm({
              title: 'Reset all workspace data?',
              description:
                'Any custom trips, stops, expenses, or settlements you added will be replaced with the original sample data.',
              confirmLabel: 'Reset Data',
              variant: 'danger',
              onConfirm: resetDemoData,
            })
          }
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Demo Data
        </Button>
      </Card>
    </div>
  );
};
