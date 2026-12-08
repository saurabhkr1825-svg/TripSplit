import { ItineraryStop, TravelMode, Trip, TripMember } from '../types';
import {
  estimateStraightLineRoute,
  hasValidCoordinates,
  transitSegmentFromRoute,
} from './geo';

/**
 * Ensures a trip always carries an explicit `tripMembers` array with join
 * timestamps and admin/member roles, deriving defaults for legacy records.
 */
export function ensureTripMembers(trip: Trip): Trip {
  if (trip.tripMembers && trip.tripMembers.length > 0) {
    return trip;
  }
  const adminId = trip.createdBy ?? trip.memberIds[0] ?? 'm1';
  const memberships: TripMember[] = trip.memberIds.map((memberId) => ({
    id: `tm-${trip.id}-${memberId}`,
    tripId: trip.id,
    memberId,
    role: memberId === adminId ? 'admin' : 'member',
    status: 'active',
    joinedAt: `${trip.startDate}T00:00:00Z`,
    leftAt: null,
  }));
  return {
    ...trip,
    createdBy: adminId,
    tripMembers: memberships,
  };
}

/**
 * Sorts stops by `dayIndex` and `order`, and refreshes straight-line route
 * estimates between consecutive stops that both have valid coordinates.
 */
export function recalculateStopEstimates(
  stops: ItineraryStop[]
): ItineraryStop[] {
  const ordered = [...stops].sort(
    (a, b) => a.dayIndex - b.dayIndex || a.order - b.order
  );
  const updatedById = new Map<string, ItineraryStop>();

  for (let idx = 0; idx < ordered.length; idx++) {
    const curr = ordered[idx];
    const next = idx < ordered.length - 1 ? ordered[idx + 1] : undefined;
    if (
      next &&
      curr.transitToNext &&
      hasValidCoordinates(curr) &&
      hasValidCoordinates(next)
    ) {
      const est = estimateStraightLineRoute(
        curr,
        next,
        curr.transitToNext.mode
      );
      updatedById.set(curr.id, {
        ...curr,
        transitToNext: transitSegmentFromRoute(est, curr.transitToNext.notes),
      });
    } else {
      updatedById.set(curr.id, curr);
    }
  }

  return stops.map((s) => updatedById.get(s.id) ?? s);
}

/**
 * Re-numbers `order` sequentially (0..N-1) for every stop on `dayIdx`.
 */
export function reindexDayStops(
  stops: ItineraryStop[],
  dayIdx: number
): ItineraryStop[] {
  const ordered = stops
    .filter((s) => s.dayIndex === dayIdx)
    .sort((a, b) => a.order - b.order);
  const orderMap = new Map(ordered.map((s, idx) => [s.id, idx]));
  return stops.map((s) =>
    s.dayIndex === dayIdx && orderMap.has(s.id)
      ? { ...s, order: orderMap.get(s.id)! }
      : s
  );
}

/**
 * Normalizes draft stops within `[0..maxDayIndex]`, reindexing each day
 * sequentially and recalculating straight-line estimates.
 */
export function normalizeDraftItineraryStops(
  stops: ItineraryStop[],
  maxDayIndex: number
): ItineraryStop[] {
  const safeMax = Math.max(0, maxDayIndex);
  let nextStops = stops.map((s) => ({
    ...s,
    dayIndex: Math.min(Math.max(0, s.dayIndex), safeMax),
  }));
  const days = Array.from(new Set(nextStops.map((s) => s.dayIndex))).sort(
    (a, b) => a - b
  );
  for (const dayIdx of days) {
    nextStops = reindexDayStops(nextStops, dayIdx);
  }
  return recalculateStopEstimates(nextStops);
}

/**
 * Updates a stop in-place (handling cross-day moves with clean reindexing) and
 * recalculates route leg estimates. Returns both the next snapshot and only the
 * stops whose persisted fields actually changed.
 */
export function applyStopUpdate(
  stops: ItineraryStop[],
  stopId: string,
  updates: Partial<Omit<ItineraryStop, 'id'>>
): {
  nextStops: ItineraryStop[];
  changedStops: ItineraryStop[];
} | null {
  const current = stops.find((s) => s.id === stopId);
  if (!current) return null;

  const targetDay = updates.dayIndex ?? current.dayIndex;
  const dayChanged = targetDay !== current.dayIndex;

  let updatedStops = stops.map((s) => {
    if (s.id !== stopId) return s;
    return {
      ...s,
      ...updates,
      dayIndex: targetDay,
      order: dayChanged
        ? stops.filter((x) => x.dayIndex === targetDay && x.id !== stopId).length
        : updates.order ?? s.order,
    };
  });

  if (dayChanged) {
    updatedStops = reindexDayStops(updatedStops, current.dayIndex);
    updatedStops = reindexDayStops(updatedStops, targetDay);
  }

  const nextStops = recalculateStopEstimates(updatedStops);
  const prevStopById = new Map(stops.map((s) => [s.id, s]));
  const changedStops = nextStops.filter((st) => {
    if (st.id === stopId) return true;
    const prevSt = prevStopById.get(st.id);
    if (!prevSt) return true;
    return (
      prevSt.dayIndex !== st.dayIndex ||
      prevSt.order !== st.order ||
      JSON.stringify(prevSt.transitToNext ?? null) !==
        JSON.stringify(st.transitToNext ?? null)
    );
  });

  return { nextStops, changedStops };
}

/**
 * Removes a stop, reindexes its day sequentially, and recalculates estimates.
 */
export function applyStopRemoval(
  stops: ItineraryStop[],
  stopId: string
): {
  removed: ItineraryStop;
  nextStops: ItineraryStop[];
  changedRemaining: ItineraryStop[];
} | null {
  const removed = stops.find((s) => s.id === stopId);
  if (!removed) return null;

  const remaining = stops.filter((s) => s.id !== stopId);
  const reindexed = reindexDayStops(remaining, removed.dayIndex);
  const nextStops = recalculateStopEstimates(reindexed);
  const prevStopById = new Map(stops.map((s) => [s.id, s]));
  const changedRemaining = nextStops.filter((st) => {
    const prevSt = prevStopById.get(st.id);
    if (!prevSt) return false;
    return (
      prevSt.order !== st.order ||
      JSON.stringify(prevSt.transitToNext ?? null) !==
        JSON.stringify(st.transitToNext ?? null)
    );
  });

  return { removed, nextStops, changedRemaining };
}

/**
 * Swaps a stop `'up'` or `'down'` within its day and recalculates estimates.
 */
export function applyStopReorder(
  stops: ItineraryStop[],
  stopId: string,
  direction: 'up' | 'down'
): {
  nextStops: ItineraryStop[];
  changedStops: ItineraryStop[];
} | null {
  const target = stops.find((s) => s.id === stopId);
  if (!target) return null;

  const dayStops = stops
    .filter((s) => s.dayIndex === target.dayIndex)
    .sort((a, b) => a.order - b.order);
  const idx = dayStops.findIndex((s) => s.id === stopId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx < 0 || swapIdx < 0 || swapIdx >= dayStops.length) return null;

  const reordered = [...dayStops];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(swapIdx, 0, moved);
  const orderMap = new Map(reordered.map((s, i) => [s.id, i]));

  const nextStops = recalculateStopEstimates(
    stops.map((s) => (orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s))
  );
  const prevStopById = new Map(stops.map((s) => [s.id, s]));
  const changedStops = nextStops.filter((st) => {
    const prevSt = prevStopById.get(st.id);
    if (!prevSt) return true;
    return (
      prevSt.order !== st.order ||
      JSON.stringify(prevSt.transitToNext ?? null) !==
        JSON.stringify(st.transitToNext ?? null)
    );
  });

  return { nextStops, changedStops };
}

/**
 * Updates a stop's `transitToNext.mode` and recalculates leg estimates.
 */
export function applyStopTravelModeUpdate(
  stops: ItineraryStop[],
  stopId: string,
  mode: TravelMode
): {
  nextStops: ItineraryStop[];
  updatedStop: ItineraryStop;
} | null {
  const exists = stops.some((s) => s.id === stopId);
  if (!exists) return null;

  const updated = stops.map((s) => {
    if (s.id !== stopId) return s;
    const prevSeg = s.transitToNext ?? {
      mode,
      durationLabel: '~20 min',
      distanceLabel: '~4.2 km',
      isEstimate: true,
      source: 'straight-line' as const,
    };
    return { ...s, transitToNext: { ...prevSeg, mode } };
  });

  const nextStops = recalculateStopEstimates(updated);
  const updatedStop = nextStops.find((s) => s.id === stopId);
  if (!updatedStop) return null;
  return { nextStops, updatedStop };
}
