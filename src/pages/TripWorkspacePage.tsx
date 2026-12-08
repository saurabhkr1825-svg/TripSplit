import React, { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  BookmarkPlus,
  Calendar,
  CheckSquare,
  List,
  Map as MapIcon,
  MapPin,
  Pencil,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Receipt,
  RotateCcw,
  Route,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ItineraryStop, Trip } from '../types';
import {
  formatCurrency,
  fromMinorUnits,
  getExpenseAmountInCurrency,
  toMinorUnits,
} from '../utils/currency';
import { getMemberById } from '../utils/settlements';
import { Avatar, AvatarStack } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, WorkspaceErrorState } from '../components/ui/EmptyState';
import { TripWorkspaceSkeleton } from '../components/ui/Skeleton';
import { AddStopModal } from '../components/trips/AddStopModal';
import { InteractiveRouteMap } from '../components/trips/InteractiveRouteMap';
import { ItineraryTimeline } from '../components/trips/ItineraryTimeline';
import { LogisticsPanel } from '../components/trips/LogisticsPanel';
import { MapStopFormCard } from '../components/trips/MapStopFormCard';
import { BalancesAndSettlements } from '../components/expenses/BalancesAndSettlements';
import { NotFoundPage } from './NotFoundPage';
import { reverseGeocodeCoords } from '../utils/geo';

type WorkspaceTab = 'itinerary' | 'expenses' | 'logistics';

function normalizeTab(raw: string | null): WorkspaceTab {
  if (raw === 'expenses' || raw === 'logistics' || raw === 'itinerary') {
    return raw;
  }
  return 'itinerary';
}

export const TripWorkspacePage: React.FC<{ trip?: Trip }> = ({
  trip: propTrip,
}) => {
  const { tripId } = useParams<{ tripId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    trips,
    members,
    expenses,
    authLoading,
    dataLoading,
    workspaceError,
    refreshWorkspace,
    closeTripWorkspace,
    openQuickExpense,
    openTripModal,
    openInviteModal,
    openSaveAsTemplateModal,
    archiveTrip,
    deleteTrip,
    deleteExpense,
    addItineraryStop,
    updateItineraryStop,
    deleteItineraryStop,
    showConfirm,
    isCurrentUserTripAdmin,
    canCurrentUserEditExpense,
  } = useApp();

  const trip =
    propTrip ?? trips.find((t) => t.id === decodeURIComponent(tripId ?? ''));

  const tab = normalizeTab(searchParams.get('tab'));
  const setTab = (nextTab: WorkspaceTab) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'itinerary') {
      next.delete('tab');
    } else {
      next.set('tab', nextTab);
    }
    setSearchParams(next, { replace: false });
  };

  const [selectedDayIndex, setSelectedDayIndex] = useState<number | 'all'>('all');
  const [activeStopId, setActiveStopId] = useState<string | null>(
    trip?.stops[0]?.id ?? null
  );
  const [mobileViewMode, setMobileViewMode] = useState<'timeline' | 'map'>(
    'timeline'
  );
  const [addStopOpen, setAddStopOpen] = useState(false);
  const [addStopDay, setAddStopDay] = useState(0);
  const [editingStop, setEditingStop] = useState<ItineraryStop | null>(null);
  const [mapSelectionMode, setMapSelectionMode] = useState(false);
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reversePlace, setReversePlace] = useState<{
    shortName?: string;
    displayName?: string;
  }>({});
  const [mapEditingStop, setMapEditingStop] = useState<ItineraryStop | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const prevTripIdRef = useRef<string | null>(null);

  useEffect(() => {
    const nextId = trip?.id ?? null;
    if (prevTripIdRef.current !== null && prevTripIdRef.current !== nextId) {
      reverseAbortRef.current?.abort();
      setSelectedDayIndex('all');
      setActiveStopId(trip?.stops[0]?.id ?? null);
      setMapSelectionMode(false);
      setDraftPin(null);
      setMapEditingStop(null);
      setReverseLoading(false);
      setReverseError(null);
      setReversePlace({});
    } else if (nextId && activeStopId === null && trip?.stops[0]?.id) {
      setActiveStopId(trip.stops[0].id);
    }
    prevTripIdRef.current = nextId;
  }, [trip?.id]);

  useEffect(() => {
    return () => {
      reverseAbortRef.current?.abort();
    };
  }, []);

  if (!propTrip && (authLoading || (dataLoading && !trip))) {
    return <TripWorkspaceSkeleton />;
  }

  if (!trip && workspaceError) {
    return (
      <WorkspaceErrorState
        title="Unable to load trip workspace"
        message={workspaceError}
        onRetry={() => void refreshWorkspace()}
        retrying={dataLoading}
        secondaryLabel="Back to My Trips"
        onSecondary={closeTripWorkspace}
      />
    );
  }

  if (!trip) {
    return (
      <NotFoundPage
        title="Trip not found"
        description="We couldn't find that trip workspace. It may have been deleted or the URL is incorrect."
      />
    );
  }

  const tripMembers = members.filter((m) => trip.memberIds.includes(m.id));
  const isAdmin = isCurrentUserTripAdmin(trip);
  const tripExpenses = expenses.filter((e) => e.tripId === trip.id);
  const totalSpent = fromMinorUnits(
    tripExpenses.reduce(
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
    Math.round((totalSpent / Math.max(1, trip.budget)) * 100)
  );

  const arrivalInfo = trip.logistics.find((l) => l.direction === 'arrival');
  const departureInfo = trip.logistics.find((l) => l.direction === 'departure');

  return (
    <div className="space-y-6 animate-fade-in min-w-0 max-w-full">
      {/* Back + Overview Header Card */}
      <div className="space-y-3 min-w-0">
        <button
          type="button"
          onClick={closeTripWorkspace}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
          Back to my trips
        </button>

        <Card className="p-4 sm:p-6 min-w-0 max-w-full">
          <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-5 min-w-0">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                <span
                  className="h-3.5 w-3.5 rounded-full shrink-0"
                  style={{ backgroundColor: trip.accentColor }}
                />
                <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight break-words min-w-0">
                  {trip.title}
                </h2>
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
                  {trip.status === 'active'
                    ? 'Active Now'
                    : trip.status === 'upcoming'
                    ? 'Upcoming'
                    : trip.status === 'planning'
                    ? 'Planning'
                    : trip.status === 'archived'
                    ? 'Archived'
                    : 'Settled'}
                </Badge>
              </div>

              <p className="text-sm text-[#64748B] break-words">
                {trip.region} · {trip.subtitle}
              </p>

              <div className="flex items-center gap-3 sm:gap-4 flex-wrap pt-1 text-xs text-[#475569] min-w-0">
                <span className="inline-flex items-center gap-1.5 tabular-nums font-medium flex-wrap">
                  <Calendar className="h-3.5 w-3.5 text-[#3B5BDB] shrink-0" />
                  <span>
                    {trip.startDate} to {trip.endDate} ({trip.days.length} days)
                  </span>
                </span>
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <AvatarStack members={tripMembers} size="xs" />
                  <span className="text-xs text-[#64748B]">
                    {tripMembers.length} travelers
                  </span>
                  <button
                    type="button"
                    onClick={() => openInviteModal(trip.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#EDF2FF] hover:border-[#C7D2FE] text-[11px] font-semibold text-[#3B5BDB] transition-colors cursor-pointer"
                  >
                    <Users className="h-3 w-3 shrink-0" />
                    Invite Members
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-wrap xl:justify-end min-w-0 w-full xl:w-auto">
              {/* Budget meter */}
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-4 py-2.5 w-full sm:w-auto sm:min-w-[200px] min-w-0">
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs mb-1">
                  <span className="text-[#64748B] font-medium">Trip Spend</span>
                  <span className="font-bold text-[#0F172A] tabular-nums">
                    {formatCurrency(totalSpent, trip.baseCurrency)} /{' '}
                    {formatCurrency(trip.budget, trip.baseCurrency)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${budgetPct}%`,
                      backgroundColor:
                        budgetPct > 90 ? '#F0523A' : trip.accentColor,
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openSaveAsTemplateModal(trip)}
                  aria-label="Save as Template"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Save as Template
                </Button>
                {isAdmin && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openTripModal(trip)}
                      aria-label="Edit trip details"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit Trip
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => archiveTrip(trip.id)}
                      aria-label={
                        trip.status === 'archived' ? 'Restore trip' : 'Archive trip'
                      }
                    >
                      {trip.status === 'archived' ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore
                        </>
                      ) : (
                        <>
                          <Archive className="h-3.5 w-3.5" />
                          Archive
                        </>
                      )}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        showConfirm({
                          title: 'Delete trip?',
                          description: `Delete "${trip.title}" along with its ${tripExpenses.length} expenses and itinerary stops?`,
                          confirmLabel: 'Delete Trip',
                          variant: 'danger',
                          onConfirm: () => deleteTrip(trip.id),
                        })
                      }
                      aria-label="Delete trip"
                      className="text-[#E11D48] hover:bg-[#FFF1F2] hover:border-[#FECDD3]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </>
                )}
                <Button
                  variant="coral"
                  onClick={() => openQuickExpense({ tripId: trip.id })}
                >
                  <Plus className="h-4 w-4" />
                  Add Trip Expense
                </Button>
              </div>
            </div>
          </div>

          {/* Arrival & Departure Quick Strip */}
          {(arrivalInfo || departureInfo) && (
            <div className="mt-5 pt-4 border-t border-[#F1F5F9] grid grid-cols-1 md:grid-cols-2 gap-3">
              {arrivalInfo && (
                <div className="flex items-center gap-3 rounded-xl bg-[#F8FAFC] px-3.5 py-2.5 border border-[#F1F5F9]">
                  <PlaneLanding className="h-4 w-4 text-[#059669] shrink-0" />
                  <div className="min-w-0 text-xs">
                    <span className="font-semibold text-[#0F172A]">
                      Arrival:{' '}
                    </span>
                    <span className="text-[#475569]">
                      {arrivalInfo.endDateTime} · {arrivalInfo.destination} (
                      {arrivalInfo.code})
                    </span>
                  </div>
                </div>
              )}
              {departureInfo && (
                <div className="flex items-center gap-3 rounded-xl bg-[#F8FAFC] px-3.5 py-2.5 border border-[#F1F5F9]">
                  <PlaneTakeoff className="h-4 w-4 text-[#3B5BDB] shrink-0" />
                  <div className="min-w-0 text-xs">
                    <span className="font-semibold text-[#0F172A]">
                      Departure:{' '}
                    </span>
                    <span className="text-[#475569]">
                      {departureInfo.startDateTime} · {departureInfo.origin} (
                      {departureInfo.code})
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Workspace Navigation Tabs */}
      <div
        data-testid="workspace-nav-bar"
        className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 border-b border-[#E2E8F0] pb-3 min-w-0 max-w-full"
      >
        <div
          data-testid="workspace-tab-list"
          className="flex items-center gap-2 flex-wrap min-w-0 w-full xl:w-auto max-w-full"
        >
          {(
            [
              {
                id: 'itinerary',
                label: 'Itinerary & Route Map',
                icon: Route,
                count: trip.stops.length,
              },
              {
                id: 'expenses',
                label: 'Expenses & Settlement',
                icon: Receipt,
                count: tripExpenses.length,
              },
              {
                id: 'logistics',
                label: 'Arrival, Bookings & Checklist',
                icon: CheckSquare,
                count: trip.logistics.length,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-3 py-2 sm:px-3.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors max-w-full whitespace-normal sm:whitespace-nowrap text-left cursor-pointer ${
                  active
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{t.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] shrink-0 ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[#F1F5F9] text-[#475569]'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Itinerary actions & Mobile Map/List Toggle */}
        {tab === 'itinerary' && (
          <div
            data-testid="workspace-itinerary-actions"
            className="flex items-center gap-2 flex-wrap min-w-0 w-full xl:w-auto justify-between sm:justify-start"
          >
            <Button
              type="button"
              size="sm"
              variant={mapSelectionMode ? 'coral' : 'secondary'}
              onClick={() => {
                if (mapSelectionMode) {
                  reverseAbortRef.current?.abort();
                  setMapSelectionMode(false);
                  setDraftPin(null);
                  setMapEditingStop(null);
                  setReverseLoading(false);
                  setReverseError(null);
                  setReversePlace({});
                } else {
                  setMapSelectionMode(true);
                  setMapEditingStop(null);
                  setMobileViewMode('map');
                }
              }}
            >
              <MapPin className="h-3.5 w-3.5" />
              {mapSelectionMode ? 'Done Picking on Map' : 'Add Stop on Map'}
            </Button>

            <div className="lg:hidden inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setMobileViewMode('timeline')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  mobileViewMode === 'timeline'
                    ? 'bg-[#EDF2FF] text-[#3B5BDB]'
                    : 'text-[#64748B]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                Timeline
              </button>
              <button
                type="button"
                onClick={() => setMobileViewMode('map')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  mobileViewMode === 'map'
                    ? 'bg-[#EDF2FF] text-[#3B5BDB]'
                    : 'text-[#64748B]'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                Map
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Tab Content */}
      {tab === 'itinerary' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start min-w-0">
          <div
            className={`lg:col-span-7 min-w-0 ${
              mobileViewMode === 'map' ? 'hidden lg:block' : 'block'
            }`}
          >
            <ItineraryTimeline
              trip={trip}
              selectedDayIndex={selectedDayIndex}
              onSelectDay={setSelectedDayIndex}
              activeStopId={activeStopId}
              onSelectStop={setActiveStopId}
              onOpenAddStop={(dayIdx) => {
                setEditingStop(null);
                setAddStopDay(dayIdx ?? 0);
                setAddStopOpen(true);
              }}
              onOpenEditStop={(stop) => {
                setEditingStop(stop);
                setAddStopDay(stop.dayIndex);
                setAddStopOpen(true);
              }}
            />
          </div>

          <div
            className={`lg:col-span-5 min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-5.5rem)] lg:overflow-y-auto lg:pr-1 space-y-4 ${
              mobileViewMode === 'timeline' ? 'hidden lg:block' : 'block'
            }`}
          >
            <InteractiveRouteMap
              trip={trip}
              selectedDayIndex={selectedDayIndex}
              activeStopId={activeStopId}
              onSelectStop={setActiveStopId}
              selectionMode={mapSelectionMode}
              draftPin={draftPin}
              compactHeight={Boolean((mapSelectionMode && draftPin) || mapEditingStop)}
              onMapClick={(lat, lng) => {
                if (!mapSelectionMode) return;
                if (
                  reverseLoading &&
                  draftPin &&
                  Math.abs(draftPin.lat - lat) < 1e-6 &&
                  Math.abs(draftPin.lng - lng) < 1e-6
                ) {
                  return;
                }
                reverseAbortRef.current?.abort();
                const controller = new AbortController();
                reverseAbortRef.current = controller;
                setMapEditingStop(null);
                setDraftPin({ lat, lng });
                setReversePlace({});
                setReverseError(null);
                setReverseLoading(true);
                void reverseGeocodeCoords(lat, lng, { signal: controller.signal }).then(
                  (res) => {
                    if (controller.signal.aborted) return;
                    setReverseLoading(false);
                    if (res.name || res.address) {
                      setReversePlace({
                        shortName: res.name,
                        displayName: res.address,
                      });
                    }
                    if (res.error) {
                      setReverseError(res.error);
                    }
                  }
                );
              }}
              onCancelSelection={() => {
                reverseAbortRef.current?.abort();
                setMapSelectionMode(false);
                setDraftPin(null);
                setMapEditingStop(null);
                setReverseLoading(false);
                setReverseError(null);
                setReversePlace({});
              }}
              onEditStop={(stop) => {
                setDraftPin(null);
                setReverseLoading(false);
                setReverseError(null);
                setReversePlace({});
                setMapEditingStop(stop);
              }}
              onDeleteStop={(stop) => {
                showConfirm({
                  title: `Remove "${stop.title}"?`,
                  description:
                    'This stop and its route leg will be removed from the itinerary.',
                  confirmLabel: 'Remove Stop',
                  variant: 'danger',
                  onConfirm: () => {
                    deleteItineraryStop(trip.id, stop.id);
                    if (mapEditingStop?.id === stop.id) {
                      setMapEditingStop(null);
                    }
                  },
                });
              }}
            />

            {((mapSelectionMode && draftPin) || mapEditingStop) && (
              <MapStopFormCard
                days={trip.days}
                selectedCoords={draftPin}
                geocodingLoading={reverseLoading}
                geocodeError={reverseError}
                suggestedName={reversePlace.shortName}
                suggestedAddress={reversePlace.displayName}
                initialDayIndex={
                  typeof selectedDayIndex === 'number' ? selectedDayIndex : 0
                }
                editingStop={mapEditingStop}
                onSave={async (payload, editingId) => {
                  if (editingId) {
                    const updated = await updateItineraryStop(
                      trip.id,
                      editingId,
                      payload
                    );
                    if (!updated) return;
                    setMapEditingStop(null);
                    setActiveStopId(editingId);
                    return;
                  }
                  const saved = await addItineraryStop(trip.id, payload);
                  if (!saved) return;
                  reverseAbortRef.current?.abort();
                  setDraftPin(null);
                  setReverseLoading(false);
                  setReverseError(null);
                  setReversePlace({});
                  setMapSelectionMode(false);
                  setActiveStopId(saved.id);
                }}
                onCancel={() => {
                  reverseAbortRef.current?.abort();
                  if (!mapEditingStop) {
                    setMapSelectionMode(false);
                  }
                  setDraftPin(null);
                  setMapEditingStop(null);
                  setReverseLoading(false);
                  setReverseError(null);
                  setReversePlace({});
                }}
              />
            )}
          </div>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="space-y-8 min-w-0">
          <BalancesAndSettlements trip={trip} />

          {/* Trip Expenses List */}
          <div className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="text-base font-bold text-[#0F172A]">
                Trip Expense Ledger ({tripExpenses.length})
              </h3>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openQuickExpense({ tripId: trip.id })}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Expense
              </Button>
            </div>

            {tripExpenses.length === 0 ? (
              <EmptyState
                icon={<Receipt className="h-5 w-5" />}
                title="No expenses logged for this trip"
                description="Add hotel bookings, meals, or transit passes to calculate group splits automatically."
                actionLabel="Add First Expense"
                onAction={() => openQuickExpense({ tripId: trip.id })}
              />
            ) : (
              <Card className="overflow-hidden min-w-0 max-w-full">
                <div className="overflow-x-auto max-w-full">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        <th className="py-3 px-4">Description</th>
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-4">Paid By</th>
                        <th className="py-3 px-4">Split</th>
                        <th className="py-3 px-4 text-right">Amount</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9] text-sm">
                      {tripExpenses.map((exp) => {
                        const payer = getMemberById(members, exp.paidById);
                        return (
                          <tr
                            key={exp.id}
                            className="hover:bg-[#F8FAFC] transition-colors"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-semibold text-[#0F172A]">
                                  {exp.title}
                                </p>
                                {exp.isFixedCost && (
                                  <Badge variant="indigo">Fixed Cost</Badge>
                                )}
                              </div>
                              <p className="text-xs text-[#64748B]">
                                {exp.date}
                                {exp.notes ? ` · ${exp.notes}` : ''}
                              </p>
                            </td>
                            <td className="py-3 px-4">
                              <Badge variant="neutral">{exp.category}</Badge>
                            </td>
                            <td className="py-3 px-4">
                              {payer && (
                                <div className="flex items-center gap-2">
                                  <Avatar member={payer} size="xs" />
                                  <span className="text-xs font-medium text-[#334155]">
                                    {payer.shortName}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-xs text-[#64748B] capitalize">
                              {exp.splitType} ({exp.splits.length})
                            </td>
                            <td className="py-3 px-4 text-right font-bold text-[#0F172A] tabular-nums">
                              <div>{formatCurrency(exp.amount, exp.currency)}</div>
                              {exp.currency !== trip.baseCurrency && (
                                <div className="text-[11px] font-medium text-[#64748B]">
                                  ≈{' '}
                                  {formatCurrency(
                                    getExpenseAmountInCurrency(
                                      exp,
                                      trip.baseCurrency
                                    ),
                                    trip.baseCurrency
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {canCurrentUserEditExpense(trip, exp) ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openQuickExpense({ editingExpense: exp })
                                    }
                                    aria-label={`Edit ${exp.title}`}
                                    className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      showConfirm({
                                        title: 'Delete expense?',
                                        description: `Remove "${exp.title}" (${formatCurrency(
                                          exp.amount,
                                          exp.currency
                                        )}) from ${trip.title}?`,
                                        confirmLabel: 'Delete',
                                        variant: 'danger',
                                        onConfirm: () => deleteExpense(exp.id),
                                      })
                                    }
                                    aria-label={`Delete ${exp.title}`}
                                    className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#FFF1F2] hover:text-[#E11D48] cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-[#64748B]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {tab === 'logistics' && <LogisticsPanel trip={trip} />}

      <AddStopModal
        open={addStopOpen}
        onClose={() => {
          setAddStopOpen(false);
          setEditingStop(null);
        }}
        trip={trip}
        defaultDayIndex={addStopDay}
        editingStop={editingStop}
      />
    </div>
  );
};
