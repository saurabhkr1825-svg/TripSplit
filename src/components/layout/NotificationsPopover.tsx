import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const NotificationsPopover: React.FC = () => {
  const {
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    openTripWorkspace,
  } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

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
        aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
        className="relative h-9 w-9 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] flex items-center justify-center text-[#475569] hover:text-[#0F172A] transition-colors cursor-pointer"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-[#F0523A] text-white text-[10px] font-bold flex items-center justify-center">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-[#E2E8F0] shadow-[0_12px_32px_rgba(15,23,42,0.12)] z-50 overflow-hidden animate-fade-in">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0]">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-[#0F172A]">
                Notifications
              </span>
              {unreadCount > 0 && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#EDF2FF] text-[#3B5BDB]">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllNotificationsRead}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#3B5BDB] hover:underline cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#F1F5F9]">
            {notifications.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[#64748B]">
                No notifications yet.
              </div>
            ) : (
              notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  markNotificationRead(n.id);
                  if (n.tripId) {
                    openTripWorkspace(n.tripId);
                    setOpen(false);
                  }
                }}
                className={`w-full text-left px-4 py-3 hover:bg-[#F8FAFC] transition-colors flex items-start gap-3 cursor-pointer ${
                  !n.read ? 'bg-[#F8FAFF]' : ''
                }`}
              >
                <span
                  className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                    !n.read ? 'bg-[#3B5BDB]' : 'bg-transparent'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#0F172A] truncate">
                      {n.title}
                    </p>
                    <span className="text-[11px] text-[#64748B] shrink-0">
                      {n.timeAgo}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748B] mt-0.5 line-clamp-2">
                    {n.description}
                  </p>
                </div>
              </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
