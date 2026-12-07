import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Smartphone } from 'lucide-react';
import { useApp } from '../../context/AppContext';

interface GetAppMenuButtonProps {
  placement?: 'down' | 'up';
  align?: 'left' | 'right';
  variant?: 'topbar' | 'sidebar' | 'inline' | 'footer';
}

export const GetAppMenuButton: React.FC<GetAppMenuButtonProps> = ({
  placement = 'down',
  align = 'right',
  variant = 'inline',
}) => {
  const { pushToast } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const buttonStyles: Record<NonNullable<GetAppMenuButtonProps['variant']>, string> = {
    topbar:
      'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#334155] whitespace-nowrap transition-colors cursor-pointer',
    sidebar:
      'w-full inline-flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-xs font-semibold text-[#0F172A] whitespace-nowrap transition-colors cursor-pointer',
    inline:
      'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#334155] whitespace-nowrap shrink-0 transition-colors cursor-pointer',
    footer:
      'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#475569] hover:text-[#0F172A] whitespace-nowrap transition-colors cursor-pointer',
  };

  const handlePlatformClick = (platform: 'iOS App Store' | 'Google Play') => {
    setOpen(false);
    pushToast({
      type: 'info',
      title: `TripSplit for ${platform}`,
      description: 'Mobile companion link is ready to sync your active trips offline.',
    });
  };

  return (
    <div className="relative inline-block" ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={buttonStyles[variant]}
      >
        <span className="inline-flex items-center gap-1.5">
          <Smartphone className="h-3.5 w-3.5 text-[#3B5BDB]" />
          <span>Get the app</span>
        </span>
        <ChevronDown
          className={`h-3 w-3 text-[#64748B] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Get the TripSplit app"
          className={`absolute z-50 w-64 max-w-[calc(100vw-2rem)] bg-white rounded-2xl border border-[#E2E8F0] shadow-[0_14px_34px_rgba(15,23,42,0.14)] p-4 ${
            placement === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <p className="text-xs font-bold text-[#0F172A]">
                Download TripSplit Mobile
              </p>
              <p className="text-[11px] text-[#64748B]">
                Offline maps &amp; instant expense capture
              </p>
            </div>
          </div>

          {/* Crisp QR graphic */}
          <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] mb-3">
            <svg
              width="56"
              height="56"
              viewBox="0 0 28 28"
              fill="none"
              aria-hidden="true"
              className="shrink-0 rounded-md bg-white p-1 border border-[#E2E8F0]"
            >
              <rect x="2" y="2" width="8" height="8" rx="1" stroke="#0F172A" strokeWidth="1.8" />
              <rect x="4.5" y="4.5" width="3" height="3" fill="#0F172A" />
              <rect x="18" y="2" width="8" height="8" rx="1" stroke="#0F172A" strokeWidth="1.8" />
              <rect x="20.5" y="4.5" width="3" height="3" fill="#0F172A" />
              <rect x="2" y="18" width="8" height="8" rx="1" stroke="#0F172A" strokeWidth="1.8" />
              <rect x="4.5" y="20.5" width="3" height="3" fill="#0F172A" />
              <rect x="13" y="4" width="2" height="2" fill="#3B5BDB" />
              <rect x="13" y="8" width="2" height="4" fill="#0F172A" />
              <rect x="4" y="13" width="4" height="2" fill="#0F172A" />
              <rect x="11" y="13" width="6" height="2" fill="#3B5BDB" />
              <rect x="19" y="13" width="5" height="2" fill="#0F172A" />
              <rect x="13" y="18" width="3" height="3" fill="#0F172A" />
              <rect x="18" y="18" width="3" height="2" fill="#0F172A" />
              <rect x="22" y="21" width="4" height="4" fill="#F0523A" />
              <rect x="14" y="23" width="5" height="2" fill="#0F172A" />
            </svg>
            <div className="text-[11px] text-[#475569] leading-snug">
              Scan with your phone camera to sync your itineraries &amp; group splits.
            </div>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => handlePlatformClick('iOS App Store')}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#0F172A] text-white text-xs font-semibold hover:bg-[#1E293B] transition-colors cursor-pointer"
            >
              <span>Download for iOS</span>
              <Download className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handlePlatformClick('Google Play')}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] text-xs font-semibold hover:bg-[#F8FAFC] transition-colors cursor-pointer"
            >
              <span>Download for Android</span>
              <Download className="h-3.5 w-3.5 text-[#64748B]" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
