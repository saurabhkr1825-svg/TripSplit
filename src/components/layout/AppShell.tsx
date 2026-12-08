import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  ChevronRight,
  Compass,
  LayoutDashboard,
  Menu,
  Plus,
  Receipt,
  RefreshCw,
  Scale,
  Settings,
  X,
} from 'lucide-react';
import { NavSection, useApp } from '../../context/AppContext';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ChangeLanguageMenu } from './ChangeLanguageMenu';
import { GetAppMenuButton } from './GetAppMenuButton';
import { NotificationsPopover } from './NotificationsPopover';
import { ProfilePopover } from './ProfilePopover';

const NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'trips', label: 'My Trips', icon: Compass },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'balances', label: 'Balances', icon: Scale },
  { id: 'settlement', label: 'Settlement', icon: ArrowLeftRight },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const TripSplitLogo: React.FC = () => (
  <div className="flex items-center gap-2.5">
    <svg
      width="30"
      height="30"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="9" fill="#3B5BDB" />
      <path
        d="M9 21.5C9 15.7 13.7 11 19.5 11H23"
        stroke="white"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M19.5 7.5L23.5 11L19.5 14.5"
        stroke="white"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9.5" cy="21.5" r="2.75" fill="#F0523A" stroke="white" strokeWidth="1.5" />
      <circle cx="21" cy="21.5" r="2.5" fill="#10B981" />
    </svg>
    <div className="leading-none">
      <span className="font-display text-[17px] font-extrabold tracking-tight text-[#0F172A]">
        Trip<span className="text-[#3B5BDB]">Split</span>
      </span>
    </div>
  </div>
);

export const AppShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const {
    activeNav,
    setActiveNav,
    trips,
    selectedTripId,
    openTripWorkspace,
    openQuickExpense,
    setCreateTripModalOpen,
    currentUser,
    isSyncing,
    triggerSyncPreview,
    isDemoMode,
    isAuthenticated,
    authLoading,
  } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileMenuOpen]);

  const isAuthRoute =
    activeNav === 'login' ||
    activeNav === 'register' ||
    activeNav === 'auth-callback';
  const showWorkspaceChrome =
    !isAuthRoute && (isDemoMode || (isAuthenticated && !authLoading));

  const selectedTrip = trips.find((t) => t.id === selectedTripId);

  const pageTitle = (() => {
    if (activeNav === 'trips' && selectedTrip) return selectedTrip.title;
    if (activeNav === 'templates') return 'Trip Templates';
    if (activeNav === 'stays') return 'Stays & Bookings';
    if (activeNav === 'login') return 'Sign In';
    if (activeNav === 'register') return 'Create Account';
    if (activeNav === 'auth-callback') return 'Email Confirmation';
    if (activeNav === 'not-found') return 'Not Found';
    const item = NAV_ITEMS.find((n) => n.id === activeNav);
    return item?.label ?? 'Dashboard';
  })();

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#E2E8F0]">
        <button
          type="button"
          onClick={() => {
            setActiveNav('dashboard');
            onNavigate?.();
          }}
          aria-label="TripSplit Dashboard"
          className="cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB]"
        >
          <TripSplitLogo />
        </button>
        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation"
            className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="p-4 flex-1 overflow-y-auto space-y-6">
        <Button
          variant="primary"
          fullWidth
          onClick={() => {
            openQuickExpense();
            onNavigate?.();
          }}
        >
          <Plus className="h-4 w-4" />
          Quick Expense
        </Button>

        <nav aria-label="Primary navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeNav === item.id && !(item.id === 'trips' && selectedTripId);
            const isTripParentActive =
              item.id === 'trips' && activeNav === 'trips';
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive || isTripParentActive ? 'page' : undefined}
                onClick={() => {
                  setActiveNav(item.id);
                  onNavigate?.();
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB] ${
                  isActive || isTripParentActive
                    ? 'bg-[#EDF2FF] text-[#3B5BDB] font-semibold'
                    : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive || isTripParentActive
                      ? 'text-[#3B5BDB]'
                      : 'text-[#64748B]'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div>
          <div className="flex items-center justify-between px-3 mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Your Trips
            </span>
            <button
              type="button"
              onClick={() => {
                setCreateTripModalOpen(true);
                onNavigate?.();
              }}
              aria-label="Create new trip"
              className="h-5 w-5 rounded-md hover:bg-[#F1F5F9] flex items-center justify-center text-[#64748B] hover:text-[#0F172A] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1">
            {trips
              .filter((t) => t.status !== 'archived')
              .map((trip) => {
              const isOpen =
                activeNav === 'trips' && selectedTripId === trip.id;
              return (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => {
                    openTripWorkspace(trip.id);
                    onNavigate?.();
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                    isOpen
                      ? 'bg-[#F1F5F9] text-[#0F172A] font-semibold'
                      : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: trip.accentColor }}
                    />
                    <span className="truncate">{trip.title}</span>
                  </span>
                  {trip.status === 'active' && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] shrink-0" title="Active now" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="p-3 border-t border-[#E2E8F0] bg-[#FAFAFC] space-y-2.5">
        <GetAppMenuButton variant="sidebar" placement="up" align="left" />
        <div className="flex items-center gap-2.5 px-2 py-1">
          <Avatar member={currentUser} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#0F172A] truncate">
              {currentUser.name}
            </p>
            <p className="text-[11px] text-[#64748B] truncate">
              {currentUser.role} · Collaborative
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop Sidebar (authenticated/workspace only) */}
      {showWorkspaceChrome && (
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-[#E2E8F0] z-30">
          {renderSidebarContent()}
        </aside>
      )}

      {/* Tablet/Mobile Slide-Over Drawer */}
      {showWorkspaceChrome && mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation drawer"
        >
          <div
            className="fixed inset-0 bg-[#0F172A]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-[#E2E8F0] z-10 animate-fade-in">
            {renderSidebarContent(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 ${
          showWorkspaceChrome ? 'lg:pl-64' : ''
        }`}
      >
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-[#E2E8F0] px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {showWorkspaceChrome ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                className="lg:hidden h-9 w-9 rounded-lg border border-[#E2E8F0] flex items-center justify-center text-[#475569] hover:bg-[#F8FAFC] cursor-pointer shrink-0"
              >
                <Menu className="h-4 w-4" />
              </button>
            ) : (
              <TripSplitLogo />
            )}

            <div className="flex items-center gap-2 min-w-0">
              {!showWorkspaceChrome ? null : activeNav === 'trips' && selectedTrip ? (
                <div className="flex items-center gap-1.5 text-sm min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveNav('trips')}
                    className="text-[#64748B] hover:text-[#0F172A] font-medium hidden sm:inline cursor-pointer"
                  >
                    Trips
                  </button>
                  <ChevronRight className="h-3.5 w-3.5 text-[#64748B] hidden sm:inline shrink-0" />
                  <h1 className="font-display font-bold text-base sm:text-lg text-[#0F172A] truncate">
                    {selectedTrip.title}
                  </h1>
                </div>
              ) : (
                <h1 className="font-display font-bold text-base sm:text-lg text-[#0F172A] truncate">
                  {pageTitle}
                </h1>
              )}
            </div>
          </div>

          {showWorkspaceChrome ? (
            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden lg:inline-block">
                <GetAppMenuButton variant="topbar" placement="down" align="right" />
              </div>

              <button
                type="button"
                onClick={triggerSyncPreview}
                aria-label="Sync workspace"
                title="Sync & preview loading state"
                className="hidden sm:inline-flex h-9 w-9 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] items-center justify-center text-[#475569] hover:text-[#0F172A] transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isSyncing ? 'animate-spin text-[#3B5BDB]' : ''}`}
                />
              </button>

              <div className="hidden sm:flex">
                <Button
                  variant="coral"
                  size="sm"
                  onClick={() => openQuickExpense()}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Expense</span>
                  <kbd className="hidden xl:inline-block ml-1 px-1.5 py-0.5 text-[10px] font-semibold bg-white/20 rounded">
                    E
                  </kbd>
                </Button>
              </div>

              <NotificationsPopover />
              <ProfilePopover />
            </div>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant={activeNav === 'login' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setActiveNav('login')}
              >
                Log in
              </Button>
              <Button
                variant={activeNav === 'register' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setActiveNav('register')}
              >
                Sign up
              </Button>
            </div>
          )}
        </header>

        {/* Page Body */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1360px] w-full mx-auto min-w-0">
          {children}
        </main>

        {/* Workspace Footer with landmarks & mobile-accessible Language / App menus */}
        <footer
          role="contentinfo"
          className={`bg-white border-t border-[#E2E8F0] px-4 sm:px-6 lg:px-8 ${
            showWorkspaceChrome ? 'pt-4 pb-24 md:py-4' : 'py-4'
          }`}
        >
          <div className="max-w-[1360px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-4 flex-wrap text-xs text-[#64748B]">
              <span className="font-semibold text-[#0F172A]">TripSplit</span>
              {(showWorkspaceChrome
                ? ([
                    { id: 'dashboard', label: 'Dashboard', href: '/' },
                    { id: 'templates', label: 'Trip Templates', href: '/templates' },
                    { id: 'stays', label: 'Stays & Bookings', href: '/stays' },
                  ] as const)
                : ([
                    { id: 'login', label: 'Log in', href: '/login' },
                    { id: 'register', label: 'Sign up', href: '/register' },
                  ] as const)
              ).map((lnk) => (
                <a
                  key={lnk.id}
                  href={lnk.href}
                  onClick={(e) => {
                    e.preventDefault();
                    setActiveNav(lnk.id);
                  }}
                  className="hover:text-[#0F172A] transition-colors"
                >
                  {lnk.label}
                </a>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {showWorkspaceChrome && (
                <GetAppMenuButton variant="footer" placement="up" align="left" />
              )}
              <ChangeLanguageMenu placement="up" align="right" />
            </div>
          </div>
        </footer>
      </div>

      {/* Mobile Bottom Navigation */}
      {showWorkspaceChrome && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#E2E8F0] px-2 py-1.5 flex items-center justify-around"
        >
          <button
            type="button"
            aria-current={activeNav === 'dashboard' ? 'page' : undefined}
            onClick={() => setActiveNav('dashboard')}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB] ${
              activeNav === 'dashboard' ? 'text-[#3B5BDB]' : 'text-[#64748B]'
            }`}
          >
            <LayoutDashboard className="h-5 w-5" />
            <span>Home</span>
          </button>

          <button
            type="button"
            aria-current={activeNav === 'trips' ? 'page' : undefined}
            onClick={() => setActiveNav('trips')}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB] ${
              activeNav === 'trips' ? 'text-[#3B5BDB]' : 'text-[#64748B]'
            }`}
          >
            <Compass className="h-5 w-5" />
            <span>Trips</span>
          </button>

          <button
            type="button"
            onClick={() => openQuickExpense()}
            aria-label="Quick add expense"
            className="flex items-center justify-center h-11 w-11 -mt-5 rounded-full bg-[#F0523A] text-white shadow-[0_4px_12px_rgba(240,82,58,0.35)] border-2 border-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB]"
          >
            <Plus className="h-5 w-5" />
          </button>

          <button
            type="button"
            aria-current={activeNav === 'expenses' ? 'page' : undefined}
            onClick={() => setActiveNav('expenses')}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB] ${
              activeNav === 'expenses' ? 'text-[#3B5BDB]' : 'text-[#64748B]'
            }`}
          >
            <Receipt className="h-5 w-5" />
            <span>Expenses</span>
          </button>

          <button
            type="button"
            aria-current={activeNav === 'analytics' ? 'page' : undefined}
            onClick={() => setActiveNav('analytics')}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB] ${
              activeNav === 'analytics' ? 'text-[#3B5BDB]' : 'text-[#64748B]'
            }`}
          >
            <BarChart3 className="h-5 w-5" />
            <span>Analytics</span>
          </button>
        </nav>
      )}
    </div>
  );
};
