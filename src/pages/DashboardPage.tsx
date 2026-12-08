import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  Compass,
  Link2,
  MapPin,
  Plus,
  Receipt,
  TrendingUp,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TripStatus } from '../types';
import {
  formatCurrency,
  fromMinorUnits,
  getExpenseAmountInCurrency,
  toMinorUnits,
} from '../utils/currency';
import {
  calculateMemberBalances,
  getMemberById,
} from '../utils/settlements';
import { Avatar, AvatarStack } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, WorkspaceErrorState } from '../components/ui/EmptyState';
import { DashboardSkeleton } from '../components/ui/Skeleton';
import { GetAppMenuButton } from '../components/layout/GetAppMenuButton';

const STATUS_BADGE: Record<
  TripStatus,
  { label: string; variant: 'emerald' | 'indigo' | 'amber' | 'neutral' }
> = {
  active: { label: 'Active Now', variant: 'emerald' },
  upcoming: { label: 'Upcoming', variant: 'indigo' },
  planning: { label: 'Planning', variant: 'amber' },
  settled: { label: 'Settled', variant: 'neutral' },
  archived: { label: 'Archived', variant: 'neutral' },
};

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    trips,
    expenses,
    settlements,
    members,
    activities,
    currentUser,
    preferredCurrency,
    isSyncing,
    dataLoading,
    workspaceError,
    refreshWorkspace,
    openTripWorkspace,
    openInviteModal,
    openQuickExpense,
    setCreateTripModalOpen,
    setActiveNav,
  } = useApp();

  const [activityFilter, setActivityFilter] = useState<
    'all' | 'expense' | 'itinerary' | 'settlement'
  >('all');

  if (isSyncing || (dataLoading && trips.length === 0)) {
    return <DashboardSkeleton />;
  }

  if (workspaceError && trips.length === 0) {
    return (
      <WorkspaceErrorState
        title="Could not sync your trips"
        message={workspaceError}
        onRetry={() => void refreshWorkspace()}
        retrying={dataLoading}
      />
    );
  }

  // Total group spending across all trips in preferredCurrency
  const totalGroupSpending = fromMinorUnits(
    expenses.reduce(
      (sum, exp) =>
        sum +
        toMinorUnits(
          getExpenseAmountInCurrency(exp, preferredCurrency),
          preferredCurrency
        ),
      0
    ),
    preferredCurrency
  );

  // User's net balance across all trips
  let totalOwedToMe = 0;
  let totalIOwe = 0;
  for (const trip of trips) {
    const tripExps = expenses.filter((e) => e.tripId === trip.id);
    const tripSets = settlements.filter((s) => s.tripId === trip.id);
    const balances = calculateMemberBalances(
      trip.memberIds,
      tripExps,
      tripSets,
      preferredCurrency
    );
    const mine = balances.find((b) => b.memberId === currentUser.id);
    if (mine) {
      if (mine.netBalance > 0) totalOwedToMe += mine.netBalance;
      else if (mine.netBalance < 0) totalIOwe += Math.abs(mine.netBalance);
    }
  }
  const netPosition = totalOwedToMe - totalIOwe;

  const activeAndUpcomingTrips = trips.filter(
    (t) => t.status !== 'settled' && t.status !== 'archived'
  );
  const visibleTrips = trips.filter((t) => t.status !== 'archived');
  const totalStops = trips.reduce((acc, t) => acc + t.stops.length, 0);

  const filteredActivities = activities.filter(
    (a) => activityFilter === 'all' || a.type === activityFilter
  );

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Welcome Header & Quick Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
            Welcome back, {currentUser.shortName}
          </h2>
          <p className="text-sm text-[#64748B] mt-0.5">
            Track collaborative itineraries, route stops, and shared group balances.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            variant="secondary"
            size="md"
            onClick={() => navigate('/join')}
          >
            <Link2 className="h-4 w-4 text-[#0D9488]" />
            Join Trip
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() => setCreateTripModalOpen(true)}
          >
            <Compass className="h-4 w-4" />
            New Trip
          </Button>
          {trips.length > 0 && (
            <Button
              variant="coral"
              size="md"
              onClick={() => openQuickExpense()}
            >
              <Plus className="h-4 w-4" />
              Quick Expense
            </Button>
          )}
        </div>
      </div>

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Total Group Spending</span>
            <span className="h-8 w-8 rounded-lg bg-[#EDF2FF] text-[#3B5BDB] flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-[#0F172A] mt-2 tabular-nums">
            {formatCurrency(totalGroupSpending, preferredCurrency)}
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            Across {expenses.length} shared expenses
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Your Net Balance</span>
            <span
              className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                netPosition >= 0
                  ? 'bg-[#ECFDF5] text-[#059669]'
                  : 'bg-[#FFF1F2] text-[#E11D48]'
              }`}
            >
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`text-2xl font-extrabold mt-2 tabular-nums ${
              netPosition > 0.01
                ? 'text-[#059669]'
                : netPosition < -0.01
                ? 'text-[#E11D48]'
                : 'text-[#0F172A]'
            }`}
          >
            {formatCurrency(netPosition, preferredCurrency, { showSign: true })}
          </p>
          <p className="text-xs text-[#64748B] mt-1 tabular-nums">
            Owed {formatCurrency(totalOwedToMe, preferredCurrency)} · You owe{' '}
            {formatCurrency(totalIOwe, preferredCurrency)}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Active &amp; Upcoming Trips</span>
            <span className="h-8 w-8 rounded-lg bg-[#FFF1EE] text-[#F0523A] flex items-center justify-center">
              <Compass className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-[#0F172A] mt-2 tabular-nums">
            {activeAndUpcomingTrips.length}
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            {trips.length} total trips · {members.length} collaborators
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Planned Route Stops</span>
            <span className="h-8 w-8 rounded-lg bg-[#ECFDF5] text-[#059669] flex items-center justify-center">
              <MapPin className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-[#0F172A] mt-2 tabular-nums">
            {totalStops}
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            Synced across multi-day maps
          </p>
        </Card>
      </div>

      {/* Main Two-Column Grid: Interactive Trip Cards + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Trips List */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-[#0F172A]">
              Upcoming &amp; Active Trips
            </h3>
            <button
              type="button"
              onClick={() => setActiveNav('trips')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
            >
              View all trips
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {visibleTrips.length === 0 ? (
            <EmptyState
              icon={<Compass className="h-6 w-6" />}
              title="No trips yet"
              description="Create your first collaborative trip to build a day-by-day itinerary and split expenses cleanly with your group, or join an existing trip with an invite code."
              actionLabel="Create Your First Trip"
              onAction={() => setCreateTripModalOpen(true)}
              secondaryActionLabel="Join via Invite Code"
              onSecondaryAction={() => navigate('/join')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-4 border-t border-[#F1F5F9]">
                <div className="rounded-xl bg-[#F8FAFC] p-3 border border-[#E2E8F0]">
                  <p className="text-[11px] font-bold text-[#3B5BDB] uppercase tracking-wider">
                    1. Create or Join
                  </p>
                  <p className="text-xs text-[#475569] mt-1">
                    Start a trip with your base currency or redeem a group invite link.
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] p-3 border border-[#E2E8F0]">
                  <p className="text-[11px] font-bold text-[#0D9488] uppercase tracking-wider">
                    2. Map Your Route
                  </p>
                  <p className="text-xs text-[#475569] mt-1">
                    Search or click stops directly on the route map with day ordering.
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] p-3 border border-[#E2E8F0]">
                  <p className="text-[11px] font-bold text-[#F0523A] uppercase tracking-wider">
                    3. Split &amp; Settle
                  </p>
                  <p className="text-xs text-[#475569] mt-1">
                    Split bills fairly with late-joiner protection and minimal transfers.
                  </p>
                </div>
              </div>
            </EmptyState>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleTrips.map((trip) => {
              const tripMembers = members.filter((m) =>
                trip.memberIds.includes(m.id)
              );
              const tripExps = expenses.filter((e) => e.tripId === trip.id);
              const tripSets = settlements.filter((s) => s.tripId === trip.id);
              const tripTotal = fromMinorUnits(
                tripExps.reduce(
                  (sum, e) =>
                    sum +
                    toMinorUnits(
                      getExpenseAmountInCurrency(e, trip.baseCurrency),
                      trip.baseCurrency
                    ),
                  0
                ),
                trip.baseCurrency
              );
              const budgetPct = Math.min(
                100,
                Math.round((tripTotal / Math.max(1, trip.budget)) * 100)
              );
              const balances = calculateMemberBalances(
                trip.memberIds,
                tripExps,
                tripSets,
                trip.baseCurrency
              );
              const myBal =
                balances.find((b) => b.memberId === currentUser.id)
                  ?.netBalance ?? 0;
              const statusMeta = STATUS_BADGE[trip.status];

              return (
                <Card
                  key={trip.id}
                  onClick={() => openTripWorkspace(trip.id)}
                  className="p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: trip.accentColor }}
                        />
                        <h4 className="text-base font-bold text-[#0F172A] truncate">
                          {trip.title}
                        </h4>
                      </div>
                      <Badge variant={statusMeta.variant}>
                        {statusMeta.label}
                      </Badge>
                    </div>

                    <p className="text-xs text-[#64748B] mt-1 line-clamp-1">
                      {trip.region} · {trip.subtitle}
                    </p>

                    <div className="flex items-center gap-3 mt-3 text-xs text-[#475569]">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar className="h-3.5 w-3.5 text-[#64748B]" />
                        {trip.startDate} → {trip.endDate}
                      </span>
                      <span className="text-[#CBD5E1]">•</span>
                      <span>{trip.stops.length} stops</span>
                    </div>
                  </div>

                  {/* Budget Progress */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#64748B]">Group spend</span>
                      <span className="font-bold text-[#0F172A] tabular-nums">
                        {formatCurrency(tripTotal, trip.baseCurrency)}{' '}
                        <span className="font-normal text-[#64748B]">
                          / {formatCurrency(trip.budget, trip.baseCurrency)}
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${budgetPct}%`,
                          backgroundColor:
                            budgetPct > 90 ? '#F0523A' : trip.accentColor,
                        }}
                      />
                    </div>
                  </div>

                  {/* Footer: Avatars & Your Balance */}
                  <div className="pt-3 border-t border-[#F1F5F9] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AvatarStack members={tripMembers} size="xs" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openInviteModal(trip.id);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#EDF2FF] text-[10px] font-semibold text-[#3B5BDB] transition-colors cursor-pointer"
                      >
                        <UserPlus className="h-2.5 w-2.5" />
                        Invite
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {(() => {
                        const myBalMinor = toMinorUnits(myBal, trip.baseCurrency);
                        return (
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              myBalMinor > 0
                                ? 'text-[#059669]'
                                : myBalMinor < 0
                                ? 'text-[#E11D48]'
                                : 'text-[#64748B]'
                            }`}
                          >
                            {myBalMinor === 0
                              ? 'Settled'
                              : `${myBalMinor > 0 ? 'Owed ' : 'You owe '}${formatCurrency(
                                  Math.abs(myBal),
                                  trip.baseCurrency
                                )}`}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </Card>
              );
            })}
            </div>
          )}
        </div>

        {/* Right: Recent Collaborative Activity */}
        <div className="lg:col-span-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#0F172A]">
              Recent Activity
            </h3>
            <button
              type="button"
              onClick={() => setActiveNav('expenses')}
              className="text-xs font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
            >
              Full ledger
            </button>
          </div>

          <Card className="p-4 space-y-4">
            <div className="flex items-center gap-1 bg-[#F1F5F9] p-1 rounded-xl">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'expense', label: 'Expenses' },
                  { id: 'itinerary', label: 'Routes' },
                  { id: 'settlement', label: 'Settled' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivityFilter(tab.id)}
                  className={`flex-1 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    activityFilter === tab.id
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="divide-y divide-[#F1F5F9]">
              {filteredActivities.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#64748B]">
                  No activity yet. Trips, stops, expenses, and settlements will appear here.
                </p>
              ) : (
                filteredActivities.slice(0, 6).map((act) => {
                const actor = getMemberById(members, act.actorId);
                const trip = trips.find((t) => t.id === act.tripId);
                return (
                  <div
                    key={act.id}
                    className="py-3 first:pt-1 last:pb-1 flex items-start gap-3"
                  >
                    {actor && <Avatar member={actor} size="sm" />}
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-[#334155] leading-snug">
                        <span className="font-bold text-[#0F172A]">
                          {actor?.shortName}
                        </span>{' '}
                        {act.message}
                      </p>
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <span className="text-[11px] text-[#64748B] truncate">
                          {trip?.title} · {act.timestamp}
                        </span>
                        {act.amount !== undefined && act.currency && (
                          <span className="text-[11px] font-bold text-[#0F172A] tabular-nums shrink-0">
                            {formatCurrency(act.amount, act.currency)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
              )}
            </div>

            <Button
              variant="secondary"
              size="sm"
              fullWidth
              onClick={() =>
                trips.length > 0 ? openQuickExpense() : setCreateTripModalOpen(true)
              }
            >
              <Receipt className="h-3.5 w-3.5" />
              {trips.length > 0 ? 'Log New Group Expense' : 'Create a Trip First'}
            </Button>
          </Card>

          <Card className="p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#0F172A]">
                Travel offline with TripSplit
              </p>
              <p className="text-[11px] text-[#64748B] truncate">
                Sync routes &amp; split receipts on the go
              </p>
            </div>
            <GetAppMenuButton variant="inline" placement="up" align="right" />
          </Card>
        </div>
      </div>
    </div>
  );
};
