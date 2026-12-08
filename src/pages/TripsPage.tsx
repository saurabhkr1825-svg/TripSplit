import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, BookmarkPlus, Calendar, Compass, Link2, MapPin, Plus, Search, UserPlus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TripStatus } from '../types';
import {
  formatCurrency,
  fromMinorUnits,
  getExpenseAmountInCurrency,
  toMinorUnits,
} from '../utils/currency';
import { AvatarStack } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, WorkspaceErrorState } from '../components/ui/EmptyState';
import { TripsPageSkeleton } from '../components/ui/Skeleton';

export const TripsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    trips,
    openTripWorkspace,
    openInviteModal,
    openSaveAsTemplateModal,
    members,
    expenses,
    dataLoading,
    isSyncing,
    workspaceError,
    refreshWorkspace,
    setCreateTripModalOpen,
    setActiveNav,
  } = useApp();

  const [statusFilter, setStatusFilter] = useState<TripStatus | 'all'>('all');
  const [search, setSearch] = useState('');

  if ((dataLoading || isSyncing) && trips.length === 0) {
    return <TripsPageSkeleton />;
  }

  if (workspaceError && trips.length === 0) {
    return (
      <WorkspaceErrorState
        title="Unable to load your trips"
        message={workspaceError}
        onRetry={() => void refreshWorkspace()}
        retrying={dataLoading}
      />
    );
  }

  const filtered = trips.filter((t) => {
    const matchesStatus =
      statusFilter === 'all'
        ? t.status !== 'archived'
        : t.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.region.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
            My Trips &amp; Collaborative Routes
          </h2>
          <p className="text-sm text-[#64748B] mt-0.5">
            Select any trip to manage its day-by-day itinerary, bookings, and shared group ledger.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            variant="secondary"
            onClick={() => navigate('/join')}
          >
            <Link2 className="h-4 w-4 text-[#0D9488]" />
            Join via Code
          </Button>
          <Button
            variant="secondary"
            onClick={() => setActiveNav('templates')}
          >
            <BookOpen className="h-4 w-4 text-[#3B5BDB]" />
            Trip Templates
          </Button>
          <Button variant="primary" onClick={() => setCreateTripModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Create New Trip
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              { id: 'all', label: 'All Trips' },
              { id: 'active', label: 'Active' },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'planning', label: 'Planning' },
              { id: 'settled', label: 'Settled' },
              { id: 'archived', label: 'Archived' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                statusFilter === f.id
                  ? 'bg-[#0F172A] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search destination or trip…"
            aria-label="Search trips"
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-[#E2E8F0] bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>
      </div>

      {trips.length === 0 ? (
        <EmptyState
          icon={<Compass className="h-5 w-5" />}
          title="No trips yet"
          description="Create your first group trip to plan stops on the interactive map and track shared expenses, or enter an invite code to join a friend's trip."
          actionLabel="Create New Trip"
          onAction={() => setCreateTripModalOpen(true)}
          secondaryActionLabel="Join via Invite Code"
          onSecondaryAction={() => navigate('/join')}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Compass className="h-5 w-5" />}
          title="No matching trips"
          description="Try clearing your search or status filter, or start planning a brand-new group trip."
          actionLabel="Clear Filters"
          onAction={() => {
            setStatusFilter('all');
            setSearch('');
          }}
          secondaryActionLabel="Plan New Trip"
          onSecondaryAction={() => setCreateTripModalOpen(true)}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((trip) => {
            const tripMembers = members.filter((m) =>
              trip.memberIds.includes(m.id)
            );
            const tripExps = expenses.filter((e) => e.tripId === trip.id);
            const totalSpent = fromMinorUnits(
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

            return (
              <Card
                key={trip.id}
                onClick={() => openTripWorkspace(trip.id)}
                className="overflow-hidden flex flex-col justify-between"
              >
                {/* Clean geometric top bar */}
                <div
                  className="h-2 w-full"
                  style={{ backgroundColor: trip.accentColor }}
                />

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-lg font-bold text-[#0F172A]">
                        {trip.title}
                      </h3>
                      <Badge
                        variant={
                          trip.status === 'active'
                            ? 'emerald'
                            : trip.status === 'upcoming'
                            ? 'indigo'
                            : trip.status === 'planning'
                            ? 'amber'
                            : 'neutral'
                        }
                      >
                        {trip.status}
                      </Badge>
                    </div>

                    <p className="text-xs text-[#64748B] mt-1">
                      {trip.region} · {trip.subtitle}
                    </p>

                    <div className="mt-4 space-y-1.5 text-xs text-[#475569]">
                      <div className="flex items-center gap-2 tabular-nums">
                        <Calendar className="h-3.5 w-3.5 text-[#64748B]" />
                        {trip.startDate} → {trip.endDate} ({trip.days.length}{' '}
                        days)
                      </div>
                      <div className="flex items-center gap-2">
                        <MapPin className="h-3.5 w-3.5 text-[#64748B]" />
                        {trip.stops.length} itinerary stops ·{' '}
                        {trip.logistics.length} bookings
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#F1F5F9] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <AvatarStack members={tripMembers} size="xs" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openInviteModal(trip.id);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#EDF2FF] hover:border-[#C7D2FE] text-[11px] font-semibold text-[#3B5BDB] transition-colors cursor-pointer"
                      >
                        <UserPlus className="h-3 w-3" />
                        Invite
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openSaveAsTemplateModal(trip);
                        }}
                        aria-label={`Save ${trip.title} as template`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#ECFDF5] hover:border-[#A7F3D0] text-[11px] font-semibold text-[#059669] transition-colors cursor-pointer"
                      >
                        <BookmarkPlus className="h-3 w-3" />
                        Save Template
                      </button>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-[#64748B] block">
                        Total Spent
                      </span>
                      <span className="text-sm font-extrabold text-[#0F172A] tabular-nums">
                        {formatCurrency(totalSpent, trip.baseCurrency)}
                      </span>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
