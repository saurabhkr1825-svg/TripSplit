import React, { useEffect, useMemo, useRef, useState } from 'react';
import { List, Map as MapIcon, MapPin, Plus, Sparkles, UserPlus } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  CurrencyCode,
  ItineraryStop,
  TravelMode,
  Trip,
  TripStatus,
} from '../../types';
import {
  CURRENCY_META,
  convertCurrency,
  getCurrencyDecimals,
  getCurrencySymbol,
} from '../../utils/currency';
import { generateTripDays, isEndDateBeforeStartDate } from '../../utils/dates';
import {
  estimateStraightLineRoute,
  formatDistanceKm,
  formatDurationMinutes,
  hasValidCoordinates,
  reverseGeocodeCoords,
} from '../../utils/geo';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { AddStopModal } from './AddStopModal';
import { InteractiveRouteMap } from './InteractiveRouteMap';
import { ItineraryTimeline } from './ItineraryTimeline';
import { MapStopFormCard } from './MapStopFormCard';

function normalizeDraftStops(
  stops: ItineraryStop[],
  maxDayIndex: number
): ItineraryStop[] {
  const clamped = stops.map((s) => ({
    ...s,
    dayIndex: Math.min(Math.max(0, s.dayIndex), Math.max(0, maxDayIndex)),
  }));
  const byDay = new Map<number, ItineraryStop[]>();
  clamped.forEach((s) => {
    const arr = byDay.get(s.dayIndex) ?? [];
    arr.push(s);
    byDay.set(s.dayIndex, arr);
  });

  const normalized: ItineraryStop[] = [];
  Array.from(byDay.keys())
    .sort((a, b) => a - b)
    .forEach((dayIdx) => {
      const list = (byDay.get(dayIdx) ?? []).sort((a, b) => a.order - b.order);
      list.forEach((st, idx) => {
        const nextStop = list[idx + 1];
        let transitToNext = st.transitToNext;
        if (
          nextStop &&
          hasValidCoordinates(st) &&
          hasValidCoordinates(nextStop) &&
          transitToNext?.mode
        ) {
          const est = estimateStraightLineRoute(
            { lat: st.lat, lng: st.lng },
            { lat: nextStop.lat, lng: nextStop.lng },
            transitToNext.mode
          );
          transitToNext = {
            ...transitToNext,
            distanceLabel: formatDistanceKm(est.distanceKm),
            durationLabel: formatDurationMinutes(est.durationMin),
            isEstimate: true,
            source: 'straight-line',
          };
        }
        normalized.push({
          ...st,
          order: idx,
          transitToNext,
        });
      });
    });

  return normalized;
}

export const CreateTripModal: React.FC = () => {
  const {
    createTripModalOpen,
    editingTrip,
    closeTripModal,
    members,
    currentUserId,
    preferredCurrency,
    isCloudMode,
    openInviteModal,
    addTrip,
    updateTrip,
    setActiveNav,
  } = useApp();

  const isEditing = Boolean(editingTrip);
  const defaultBudgetForPreferred = String(
    convertCurrency(2400, 'USD', preferredCurrency)
  );

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [region, setRegion] = useState('');
  const [startDate, setStartDate] = useState('2027-01-15');
  const [endDate, setEndDate] = useState('2027-01-18');
  const [currency, setCurrency] = useState<CurrencyCode>(preferredCurrency);
  const [budget, setBudget] = useState(defaultBudgetForPreferred);
  const [mapTheme, setMapTheme] = useState<Trip['mapTheme']>('coastal');
  const [status, setStatus] = useState<TripStatus>('planning');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>(
    members.map((m) => m.id)
  );
  const [inviteAfterCreate, setInviteAfterCreate] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Draft itinerary & map-based stop creation state (used when creating a new trip)
  const [showPlanner, setShowPlanner] = useState(false);
  const [plannerMobileView, setPlannerMobileView] = useState<'map' | 'timeline'>('map');
  const [mapSelectionMode, setMapSelectionMode] = useState(false);
  const [draftStops, setDraftStops] = useState<ItineraryStop[]>([]);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | 'all'>('all');
  const [activeStopId, setActiveStopId] = useState<string | null>(null);
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reversePlace, setReversePlace] = useState<{
    shortName?: string;
    displayName?: string;
  }>({});
  const [mapEditingStop, setMapEditingStop] = useState<ItineraryStop | null>(null);
  const [manualStopOpen, setManualStopOpen] = useState(false);
  const [manualStopDay, setManualStopDay] = useState(0);
  const [manualEditingStop, setManualEditingStop] = useState<ItineraryStop | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!createTripModalOpen) {
      reverseAbortRef.current?.abort();
      return;
    }
    reverseAbortRef.current?.abort();
    setShowPlanner(false);
    setMapSelectionMode(false);
    setDraftStops([]);
    setSelectedDayIndex('all');
    setActiveStopId(null);
    setDraftPin(null);
    setMapEditingStop(null);
    setReverseLoading(false);
    setReverseError(null);
    setReversePlace({});
    setManualStopOpen(false);
    setManualEditingStop(null);
    if (editingTrip) {
      setTitle(editingTrip.title);
      setSubtitle(editingTrip.subtitle);
      setRegion(editingTrip.region);
      setStartDate(editingTrip.startDate);
      setEndDate(editingTrip.endDate);
      setCurrency(editingTrip.baseCurrency);
      setBudget(String(editingTrip.budget));
      setMapTheme(editingTrip.mapTheme);
      setStatus(editingTrip.status);
      setSelectedMemberIds(editingTrip.memberIds);
      setInviteAfterCreate(false);
    } else {
      setTitle('');
      setSubtitle('');
      setRegion('');
      setStartDate('2027-01-15');
      setEndDate('2027-01-18');
      setCurrency(preferredCurrency);
      setBudget(String(convertCurrency(2400, 'USD', preferredCurrency)));
      setMapTheme('coastal');
      setStatus('planning');
      setSelectedMemberIds(members.map((m) => m.id));
      setInviteAfterCreate(isCloudMode && members.length <= 1);
    }
    setError('');
    setSubmitting(false);
    submittingRef.current = false;
  }, [createTripModalOpen, editingTrip, members, preferredCurrency, isCloudMode]);

  useEffect(() => {
    return () => {
      reverseAbortRef.current?.abort();
    };
  }, []);

  const draftDays = useMemo(() => {
    if (isEndDateBeforeStartDate(startDate, endDate)) {
      return generateTripDays(startDate, startDate);
    }
    return generateTripDays(startDate, endDate);
  }, [startDate, endDate]);

  const normalizedDraftStops = useMemo(
    () => normalizeDraftStops(draftStops, Math.max(0, draftDays.length - 1)),
    [draftStops, draftDays.length]
  );

  const draftTrip: Trip = useMemo(
    () => ({
      id: 'draft-trip-preview',
      title: title.trim() || 'New Trip Draft',
      subtitle: subtitle.trim() || 'Draft itinerary',
      region: region.trim() || 'Destination',
      mapTheme,
      startDate,
      endDate,
      status: 'planning',
      baseCurrency: currency,
      budget: Math.max(100, Number(budget) || 2000),
      memberIds: selectedMemberIds,
      accentColor: '#3B5BDB',
      days: draftDays,
      stops: normalizedDraftStops,
      logistics: [],
      checklist: [],
    }),
    [
      title,
      subtitle,
      region,
      mapTheme,
      startDate,
      endDate,
      currency,
      budget,
      selectedMemberIds,
      draftDays,
      normalizedDraftStops,
    ]
  );

  const upsertDraftStop = (
    payload: Omit<ItineraryStop, 'id' | 'order'>,
    editingId?: string
  ) => {
    if (editingId) {
      setDraftStops((prev) =>
        prev.map((s) => (s.id === editingId ? { ...s, ...payload } : s))
      );
      setActiveStopId(editingId);
      setMapEditingStop(null);
      setManualEditingStop(null);
      return;
    }

    const newId = `draft-stop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setDraftStops((prev) => {
      const sameDayCount = prev.filter((s) => s.dayIndex === payload.dayIndex).length;
      return [
        ...prev,
        {
          ...payload,
          id: newId,
          order: sameDayCount,
        },
      ];
    });
    setActiveStopId(newId);
    setDraftPin(null);
    setReverseError(null);
    setReversePlace({});
  };

  const handleMoveDraftStop = (stopId: string, direction: 'up' | 'down') => {
    setDraftStops((prev) => {
      const target = prev.find((s) => s.id === stopId);
      if (!target) return prev;
      const dayList = prev
        .filter((s) => s.dayIndex === target.dayIndex)
        .sort((a, b) => a.order - b.order);
      const idx = dayList.findIndex((s) => s.id === stopId);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= dayList.length) return prev;
      const nextDayList = [...dayList];
      [nextDayList[idx], nextDayList[swapIdx]] = [
        nextDayList[swapIdx],
        nextDayList[idx],
      ];
      const orderMap = new Map<string, number>();
      nextDayList.forEach((st, i) => orderMap.set(st.id, i));
      return prev.map((s) =>
        orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s
      );
    });
  };

  const handleMoveDraftStopToDay = (stopId: string, newDayIndex: number) => {
    setDraftStops((prev) => {
      const sameDayCount = prev.filter(
        (s) => s.dayIndex === newDayIndex && s.id !== stopId
      ).length;
      return prev.map((s) =>
        s.id === stopId ? { ...s, dayIndex: newDayIndex, order: sameDayCount } : s
      );
    });
  };

  const handleDeleteDraftStop = (stopId: string) => {
    setDraftStops((prev) => prev.filter((s) => s.id !== stopId));
    if (activeStopId === stopId) setActiveStopId(null);
    if (mapEditingStop?.id === stopId) setMapEditingStop(null);
  };

  const handleChangeDraftTravelMode = (stopId: string, mode: TravelMode) => {
    setDraftStops((prev) =>
      prev.map((s) =>
        s.id === stopId
          ? {
              ...s,
              transitToNext: {
                ...(s.transitToNext ?? {
                  durationLabel: '~20 min',
                  distanceLabel: '~4.0 km',
                  isEstimate: true,
                  source: 'straight-line',
                }),
                mode,
              },
            }
          : s
      )
    );
  };

  const handleDraftMapClick = (lat: number, lng: number) => {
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
    void reverseGeocodeCoords(lat, lng, { signal: controller.signal }).then((res) => {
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
    });
  };

  const handleCurrencyChange = (nextCurrency: CurrencyCode) => {
    const parsed = parseFloat(budget);
    if (Number.isFinite(parsed) && parsed > 0 && nextCurrency !== currency) {
      setBudget(String(convertCurrency(parsed, currency, nextCurrency)));
    }
    setCurrency(nextCurrency);
  };

  const toggleMember = (id: string) => {
    setSelectedMemberIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    if (!title.trim()) {
      setError('Please enter a trip name.');
      return;
    }
    if (isEndDateBeforeStartDate(startDate, endDate)) {
      setError('End date cannot be earlier than start date.');
      return;
    }

    const memberIds = selectedMemberIds.includes(currentUserId)
      ? selectedMemberIds
      : [currentUserId, ...selectedMemberIds];

    if (editingTrip) {
      const updates = {
        title: title.trim(),
        subtitle:
          subtitle.trim() || 'Collaborative itinerary & shared group ledger',
        region: region.trim() || 'Custom Destination',
        mapTheme,
        startDate,
        endDate,
        status,
        baseCurrency: currency,
        budget: Math.max(100, Number(budget) || 2000),
        memberIds,
      };
      if (!isCloudMode) {
        void updateTrip(editingTrip.id, updates);
        closeTripModal();
        return;
      }
      submittingRef.current = true;
      setSubmitting(true);
      setError('');
      try {
        const ok = await updateTrip(editingTrip.id, updates);
        if (ok) {
          closeTripModal();
        } else {
          setError('Unable to update trip details. Only trip admins can save changes.');
        }
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    const days = generateTripDays(startDate, endDate);

    const newTrip: Trip = {
      id: `trip-${Date.now()}`,
      title: title.trim(),
      subtitle:
        subtitle.trim() || 'Collaborative itinerary & shared group ledger',
      region: region.trim() || 'Custom Destination',
      mapTheme,
      startDate,
      endDate,
      status: 'planning',
      baseCurrency: currency,
      budget: Math.max(100, Number(budget) || 2000),
      memberIds,
      accentColor: '#3B5BDB',
      days,
      stops: normalizedDraftStops,
      logistics: [],
      checklist: [
        {
          id: `chk-${Date.now()}`,
          label: 'Confirm accommodation check-in details',
          assignedTo: currentUserId,
          completed: false,
          group: 'Bookings',
        },
      ],
    };

    if (!isCloudMode) {
      void addTrip(newTrip, { openInviteModal: inviteAfterCreate });
      reverseAbortRef.current?.abort();
      closeTripModal();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const ok = await addTrip(newTrip, { openInviteModal: inviteAfterCreate });
      if (ok) {
        reverseAbortRef.current?.abort();
        closeTripModal();
      } else {
        setError('Unable to create trip. Please verify your connection and try again.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        open={createTripModalOpen}
        onClose={closeTripModal}
        maxWidth={showPlanner && !isEditing ? 'xl' : 'md'}
        title={isEditing ? 'Edit Trip Details' : 'Plan a New Trip'}
        subtitle={
          isEditing
            ? 'Update destination, travel dates, budget, currency, or companions.'
            : 'Create a shared workspace for routes, bookings, initial map stops, and split expenses.'
        }
      >
      <form onSubmit={handleSubmit} className="space-y-4">
        {!isEditing && (
          <div className="flex items-center justify-between rounded-xl bg-[#F8FAFF] border border-[#DBE4FF] px-3 py-2 text-xs">
            <span className="text-[#475569]">
              Want a pre-built multi-day itinerary?
            </span>
            <button
              type="button"
              onClick={() => {
                closeTripModal();
                setActiveNav('templates');
              }}
              className="inline-flex items-center gap-1 font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Use a Trip Template
            </button>
          </div>
        )}

        <div>
          <label
            htmlFor="trip-name"
            className="block text-xs font-semibold text-[#334155] mb-1.5"
          >
            Trip Title *
          </label>
          <input
            id="trip-name"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError('');
            }}
            placeholder="e.g. Lisbon & Porto Coast"
            aria-invalid={Boolean(error)}
            className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="trip-region"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Country / Region
            </label>
            <input
              id="trip-region"
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="e.g. Portugal"
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div>
            <label
              htmlFor="trip-terrain"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Route Map Style
            </label>
            <select
              id="trip-terrain"
              value={mapTheme}
              onChange={(e) => setMapTheme(e.target.value as Trip['mapTheme'])}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              <option value="coastal">Coastal / Island</option>
              <option value="metro">City &amp; Rail</option>
              <option value="alpine">Mountains &amp; Road</option>
            </select>
          </div>
        </div>

        {isEditing && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="trip-subtitle"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Subtitle / Summary
              </label>
              <input
                id="trip-subtitle"
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Short trip tagline"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
            </div>
            <div>
              <label
                htmlFor="trip-status"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Status
              </label>
              <select
                id="trip-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TripStatus)}
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              >
                <option value="planning">Planning</option>
                <option value="upcoming">Upcoming</option>
                <option value="active">Active Now</option>
                <option value="settled">Settled</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="trip-start"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Start Date
            </label>
            <input
              id="trip-start"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setError('');
              }}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div>
            <label
              htmlFor="trip-end"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              End Date
            </label>
            <input
              id="trip-end"
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setError('');
              }}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="trip-curr"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Base Currency
            </label>
            <select
              id="trip-curr"
              value={currency}
              onChange={(e) => handleCurrencyChange(e.target.value as CurrencyCode)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              {Object.entries(CURRENCY_META).map(([code, meta]) => (
                <option key={code} value={code}>
                  {code} ({meta.symbol.trim()})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="trip-budget"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Group Budget ({getCurrencySymbol(currency).trim()})
            </label>
            <input
              id="trip-budget"
              type="number"
              min={getCurrencyDecimals(currency) === 0 ? '1' : '0.01'}
              step={getCurrencyDecimals(currency) === 0 ? '1' : 'any'}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
        </div>
        {isEditing && editingTrip && currency !== editingTrip.baseCurrency && (
          <div className="rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] px-3 py-2 text-[11px] text-[#3730A3]">
            Changing base currency from <strong>{editingTrip.baseCurrency}</strong> to{' '}
            <strong>{currency}</strong> converts the budget and trip summaries while
            preserving every expense&apos;s original currency and amount.
          </div>
        )}

        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="block text-xs font-semibold text-[#334155]">
              Travel Companions
            </span>
            {isEditing && editingTrip && (
              <button
                type="button"
                onClick={() => {
                  closeTripModal();
                  openInviteModal(editingTrip.id);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Invite / Add Friends
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {members.map((m) => {
              const checked = selectedMemberIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleMember(m.id)}
                  className={`flex items-center gap-2.5 p-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                    checked
                      ? 'border-[#3B5BDB] bg-[#EDF2FF] text-[#0F172A] font-semibold'
                      : 'border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Avatar member={m} size="xs" />
                  <span className="truncate">{m.name}</span>
                </button>
              );
            })}
          </div>
          {!isEditing && (
            <label className="mt-2.5 flex items-center gap-2 text-xs text-[#475569] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={inviteAfterCreate}
                onChange={(e) => setInviteAfterCreate(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] text-[#3B5BDB] focus:ring-[#3B5BDB]"
              />
              <span>
                Open <strong>Invite Friends</strong> link &amp; share dialog right after creating this trip
              </span>
            </label>
          )}
        </div>

        {!isEditing && (
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#0F172A]">
                  Initial Itinerary &amp; Map Stops ({normalizedDraftStops.length})
                </p>
                <p className="text-[11px] text-[#64748B]">
                  Optionally click locations on the map or add stops manually before creating your trip.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  type="button"
                  size="sm"
                  variant={mapSelectionMode ? 'coral' : 'secondary'}
                  onClick={() => {
                    if (mapSelectionMode && showPlanner) {
                      reverseAbortRef.current?.abort();
                      setMapSelectionMode(false);
                      setDraftPin(null);
                      setReverseLoading(false);
                      setReverseError(null);
                    } else {
                      setShowPlanner(true);
                      setPlannerMobileView('map');
                      setMapSelectionMode(true);
                      setMapEditingStop(null);
                    }
                  }}
                >
                  <MapPin className="h-3.5 w-3.5" />
                  {mapSelectionMode && showPlanner ? 'Done Picking' : 'Add Stop on Map'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setShowPlanner(true);
                    setManualEditingStop(null);
                    setManualStopDay(
                      typeof selectedDayIndex === 'number' ? selectedDayIndex : 0
                    );
                    setManualStopOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Stop Manually
                </Button>
              </div>
            </div>

            {showPlanner && (
              <div className="space-y-3 pt-1">
                <div className="lg:hidden inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setPlannerMobileView('map')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      plannerMobileView === 'map'
                        ? 'bg-[#EDF2FF] text-[#3B5BDB]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    <MapIcon className="h-3.5 w-3.5" />
                    Map ({normalizedDraftStops.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlannerMobileView('timeline')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      plannerMobileView === 'timeline'
                        ? 'bg-[#EDF2FF] text-[#3B5BDB]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                    Itinerary ({normalizedDraftStops.length})
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  <div
                    className={`lg:col-span-6 space-y-3 ${
                      plannerMobileView === 'timeline' ? 'hidden lg:block' : 'block'
                    }`}
                  >
                    <InteractiveRouteMap
                      trip={draftTrip}
                      selectedDayIndex={selectedDayIndex}
                      activeStopId={activeStopId}
                      onSelectStop={setActiveStopId}
                      selectionMode={mapSelectionMode}
                      draftPin={draftPin}
                      compactHeight
                      onMapClick={handleDraftMapClick}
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
                      onDeleteStop={(stop) => handleDeleteDraftStop(stop.id)}
                    />

                    {((mapSelectionMode && draftPin) || mapEditingStop) && (
                      <MapStopFormCard
                        days={draftDays}
                        selectedCoords={draftPin}
                        geocodingLoading={reverseLoading}
                        geocodeError={reverseError}
                        suggestedName={reversePlace.shortName}
                        suggestedAddress={reversePlace.displayName}
                        initialDayIndex={
                          typeof selectedDayIndex === 'number' ? selectedDayIndex : 0
                        }
                        editingStop={mapEditingStop}
                        onSave={upsertDraftStop}
                        onCancel={() => {
                          reverseAbortRef.current?.abort();
                          setDraftPin(null);
                          setMapEditingStop(null);
                          setReverseLoading(false);
                          setReverseError(null);
                          setReversePlace({});
                        }}
                      />
                    )}
                  </div>

                  <div
                    className={`lg:col-span-6 max-h-[460px] overflow-y-auto pr-1 ${
                      plannerMobileView === 'map' ? 'hidden lg:block' : 'block'
                    }`}
                  >
                    <ItineraryTimeline
                      trip={draftTrip}
                      selectedDayIndex={selectedDayIndex}
                      onSelectDay={setSelectedDayIndex}
                      activeStopId={activeStopId}
                      onSelectStop={setActiveStopId}
                      hideExpenseLinks
                      onOpenAddStop={(dayIdx) => {
                        setManualEditingStop(null);
                        setManualStopDay(dayIdx ?? 0);
                        setManualStopOpen(true);
                      }}
                      onOpenEditStop={(stop) => {
                        setManualEditingStop(stop);
                        setManualStopDay(stop.dayIndex);
                        setManualStopOpen(true);
                      }}
                      onMoveStop={handleMoveDraftStop}
                      onMoveStopToDay={handleMoveDraftStopToDay}
                      onDeleteStop={(stop) => handleDeleteDraftStop(stop.id)}
                      onChangeTravelMode={handleChangeDraftTravelMode}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs font-medium text-[#E11D48]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0]">
          <Button
            variant="secondary"
            onClick={closeTripModal}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting
              ? isEditing
                ? 'Saving...'
                : 'Creating...'
              : isEditing
              ? 'Save Trip Changes'
              : 'Create Trip'}
          </Button>
        </div>
      </form>
    </Modal>

    <AddStopModal
      open={manualStopOpen}
      onClose={() => {
        setManualStopOpen(false);
        setManualEditingStop(null);
      }}
      trip={draftTrip}
      defaultDayIndex={manualStopDay}
      editingStop={manualEditingStop}
      onSaveStop={upsertDraftStop}
    />
  </>
  );
};
