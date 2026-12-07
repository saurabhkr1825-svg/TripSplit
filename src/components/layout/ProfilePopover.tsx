import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, RotateCcw, Settings, Users, Check } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Avatar } from '../ui/Avatar';

export const ProfilePopover: React.FC = () => {
  const {
    currentUser,
    members,
    switchCurrentUser,
    setActiveNav,
    resetDemoData,
    showConfirm,
    isCloudMode,
    signOut,
  } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Account and perspective switcher"
        className="flex items-center gap-2 h-9 pl-1.5 pr-2.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] transition-colors cursor-pointer"
      >
        <Avatar member={currentUser} size="xs" />
        <span className="hidden sm:inline text-xs font-semibold text-[#0F172A]">
          {currentUser.shortName}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-[#E2E8F0] shadow-[0_12px_32px_rgba(15,23,42,0.12)] z-50 overflow-hidden animate-fade-in">
          <div className="px-4 py-3 border-b border-[#E2E8F0]">
            <p className="text-sm font-bold text-[#0F172A]">
              {currentUser.name}
            </p>
            <p className="text-xs text-[#64748B] truncate">{currentUser.email}</p>
          </div>

          {!isCloudMode && (
            <div className="px-2 py-2 border-b border-[#E2E8F0]">
              <div className="px-2 py-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <Users className="h-3 w-3" />
                Preview as Traveler
              </div>
              <div className="mt-1 space-y-0.5">
                {members.map((m) => {
                  const active = m.id === currentUser.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        switchCurrentUser(m.id);
                        setOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EDF2FF] text-[#3B5BDB] font-semibold'
                          : 'text-[#334155] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Avatar member={m} size="xs" />
                        {m.name}
                      </span>
                      {active && <Check className="h-3.5 w-3.5" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="p-1.5 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setActiveNav('settings');
                setOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5 text-[#64748B]" />
              Workspace Settings
            </button>
            {isCloudMode ? (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void signOut();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#E11D48] hover:bg-[#FFF1F2] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  showConfirm({
                    title: 'Reset demo data?',
                    description:
                      'This restores all default sample trips, itineraries, expenses, and settlements.',
                    confirmLabel: 'Reset Workspace',
                    variant: 'danger',
                    onConfirm: resetDemoData,
                  });
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#E11D48] hover:bg-[#FFF1F2] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Sample Data
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
