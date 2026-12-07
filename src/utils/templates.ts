import {
  CurrencyCode,
  ItineraryStop,
  TemplateReusableLogisticsItem,
  Trip,
  TripTemplate,
  TripTemplateDraft,
  TripTemplateStop,
} from '../types';
import { addDaysToIsoDate, generateTripDays, isEndDateBeforeStartDate } from './dates';
import { convertCurrency } from './currency';
import { hasValidCoordinates } from './geo';

export const TEMPLATE_CATEGORIES = [
  'City & Rail',
  'Coastal',
  'Road Trip',
  'Cultural',
  'Adventure',
  'Custom',
] as const;

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Derives a human-readable stay duration from HH:MM arrival and departure times.
 */
export function computeStayDurationLabel(
  arrivalTime?: string,
  departureTime?: string
): string {
  if (!arrivalTime || !departureTime) return '';
  const parse = (val: string): number | null => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(val.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };

  const start = parse(arrivalTime);
  const end = parse(departureTime);
  if (start === null || end === null || end === start) return '';

  const diffMin = end > start ? end - start : 24 * 60 - start + end;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Parses stay duration expressions like "90", "90m", "2h", "1.5h", or "1h 30m" into total minutes.
 */
export function parseStayDurationMinutes(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  const comboMatch = /^(\d+)\s*h(?:\s*(\d+)\s*m?)?$/.exec(trimmed);
  if (comboMatch) {
    const hrs = Number(comboMatch[1]);
    const mins = comboMatch[2] ? Number(comboMatch[2]) : 0;
    const total = hrs * 60 + mins;
    return total > 0 && total <= 24 * 60 ? total : null;
  }

  const decimalHoursMatch = /^(\d+(?:\.\d+)?)\s*h$/.exec(trimmed);
  if (decimalHoursMatch) {
    const total = Math.round(Number(decimalHoursMatch[1]) * 60);
    return total > 0 && total <= 24 * 60 ? total : null;
  }

  const minsMatch = /^(\d+)\s*m(?:in(?:s)?)?$/.exec(trimmed);
  if (minsMatch) {
    const total = Number(minsMatch[1]);
    return total > 0 && total <= 24 * 60 ? total : null;
  }

  if (/^\d+$/.test(trimmed)) {
    const total = Number(trimmed);
    return total > 0 && total <= 24 * 60 ? total : null;
  }

  return null;
}

/**
 * Adds a positive number of minutes to an HH:MM string, wrapping cleanly within a 24h clock.
 */
export function addMinutesToTimeString(timeStr: string, minutesToAdd: number): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!m || !Number.isFinite(minutesToAdd) || minutesToAdd <= 0) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  const total = (h * 60 + min + Math.round(minutesToAdd)) % (24 * 60);
  const outH = String(Math.floor(total / 60)).padStart(2, '0');
  const outM = String(total % 60).padStart(2, '0');
  return `${outH}:${outM}`;
}

export function mapMapThemeToCategory(mapTheme: Trip['mapTheme']): string {
  if (mapTheme === 'coastal') return 'Coastal';
  if (mapTheme === 'metro') return 'City & Rail';
  if (mapTheme === 'alpine') return 'Road Trip';
  return 'Custom';
}

/**
 * Extracts a privacy-safe, reusable template draft from an existing trip.
 * Never copies expenses, splits, settlements, balances, invites, members, or booking confirmation codes.
 */
export function extractTemplateDraftFromTrip(trip: Trip): TripTemplateDraft {
  const durationDays = Math.max(1, trip.days.length || 1);
  const sortedStops = [...trip.stops].sort(
    (a, b) => a.dayIndex - b.dayIndex || a.order - b.order
  );

  const normalizedStops = normalizeTemplateStops(
    sortedStops.map((stop) => ({
      dayNumber: Math.min(durationDays, Math.max(1, stop.dayIndex + 1)),
      order: stop.order,
      name: stop.title.trim() || 'Untitled Stop',
      category: stop.category,
      address: stop.address ?? '',
      arrivalTime: stop.arrivalTime || '10:00',
      departureTime: stop.departureTime || '12:00',
      stayDuration: computeStayDurationLabel(stop.arrivalTime, stop.departureTime),
      notes: stop.notes?.trim() || undefined,
      lat: hasValidCoordinates(stop) ? stop.lat : undefined,
      lng: hasValidCoordinates(stop) ? stop.lng : undefined,
      transitToNext: stop.transitToNext
        ? {
            mode: stop.transitToNext.mode,
            durationLabel: stop.transitToNext.durationLabel,
            distanceLabel: stop.transitToNext.distanceLabel,
            notes: stop.transitToNext.notes,
            isEstimate: stop.transitToNext.isEstimate,
            source: stop.transitToNext.source,
          }
        : undefined,
    })),
    durationDays
  );

  const reusableLogistics: TemplateReusableLogisticsItem[] = (trip.logistics ?? [])
    .filter((item) => Boolean(item.title?.trim()))
    .map((item) => ({
      type: item.type,
      direction: item.direction,
      title: item.title.trim(),
      provider: item.provider?.trim() ?? '',
      origin: item.origin?.trim() || undefined,
      destination: item.destination?.trim() || undefined,
    }));

  const daysMeta = Array.from({ length: durationDays }, (_, i) => ({
    label: trip.days[i]?.label?.trim() || `Day ${i + 1}`,
    summary: trip.days[i]?.summary?.trim() || `Day ${i + 1} itinerary`,
  }));

  return {
    sourceTripId: trip.id,
    name: `${trip.title} Template`,
    description: trip.subtitle?.trim() || '',
    destination: trip.region?.trim() || '',
    category: mapMapThemeToCategory(trip.mapTheme),
    mapTheme: trip.mapTheme,
    baseCurrency: trip.baseCurrency,
    estimatedBudget: trip.budget > 0 ? trip.budget : null,
    durationDays,
    visibility: 'private',
    daysMeta,
    reusableLogistics,
    stops: normalizedStops,
  };
}

/**
 * Ensures every stop has a valid dayNumber [1..durationDays], contiguous 0-based order
 * per day without duplicates, and paired coordinates.
 */
export function normalizeTemplateStops<
  T extends Omit<TripTemplateStop, 'id' | 'templateId'>
>(stops: T[], durationDays: number): T[] {
  const safeDuration = Math.max(1, Math.min(60, Math.round(durationDays) || 1));
  const byDay = new Map<number, T[]>();

  const orderedInput = [...stops].sort(
    (a, b) => a.dayNumber - b.dayNumber || a.order - b.order
  );

  for (const stop of orderedInput) {
    const safeDay = Math.min(safeDuration, Math.max(1, Math.round(stop.dayNumber) || 1));
    const coordsValid = hasValidCoordinates(stop);
    const list = byDay.get(safeDay) ?? [];
    list.push({
      ...stop,
      dayNumber: safeDay,
      name: stop.name.trim(),
      address: stop.address?.trim() ?? '',
      arrivalTime: stop.arrivalTime || '10:00',
      departureTime: stop.departureTime || '12:00',
      stayDuration:
        stop.stayDuration?.trim() ||
        computeStayDurationLabel(stop.arrivalTime, stop.departureTime),
      lat: coordsValid ? stop.lat : undefined,
      lng: coordsValid ? stop.lng : undefined,
    });
    byDay.set(safeDay, list);
  }

  const normalized: T[] = [];
  const sortedDays = Array.from(byDay.keys()).sort((a, b) => a - b);
  for (const day of sortedDays) {
    const dayStops = byDay.get(day)!;
    dayStops.forEach((s, idx) => {
      normalized.push({
        ...s,
        order: idx,
      });
    });
  }

  return normalized;
}

export function validateTemplateDraft(draft: TripTemplateDraft): string | null {
  if (!draft.name.trim()) {
    return 'Template name is required.';
  }
  if (
    !Number.isInteger(draft.durationDays) ||
    draft.durationDays < 1 ||
    draft.durationDays > 60
  ) {
    return 'Recommended duration must be between 1 and 60 days.';
  }
  if (
    draft.estimatedBudget !== null &&
    draft.estimatedBudget !== undefined &&
    (!Number.isFinite(draft.estimatedBudget) || draft.estimatedBudget < 0)
  ) {
    return 'Estimated budget must be zero or positive.';
  }

  for (let i = 0; i < draft.stops.length; i++) {
    const stop = draft.stops[i];
    if (!stop.name.trim()) {
      return `Stop #${i + 1} must have a name.`;
    }
    if (
      !Number.isInteger(stop.dayNumber) ||
      stop.dayNumber < 1 ||
      stop.dayNumber > draft.durationDays
    ) {
      return `Stop "${stop.name}" has an invalid day number (${stop.dayNumber}).`;
    }
    const hasLat = typeof stop.lat === 'number' && Number.isFinite(stop.lat);
    const hasLng = typeof stop.lng === 'number' && Number.isFinite(stop.lng);
    if (hasLat !== hasLng) {
      return `Stop "${stop.name}" must specify both latitude and longitude or neither.`;
    }
  }

  return null;
}

export interface UseTemplateTripInput {
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: CurrencyCode;
  budget?: number | null;
  memberIds: string[];
  currentUserId: string;
}

/**
 * Builds an independent new Trip payload from a template with brand-new IDs,
 * recalculated day dates, preserved itinerary order & transport modes, and ZERO
 * expenses, settlements, balances, or old member histories.
 */
export function buildTripPayloadFromTemplate(
  template: TripTemplate,
  input: UseTemplateTripInput
): Trip {
  if (!input.title.trim()) {
    throw new Error('New trip name is required.');
  }
  if (!input.startDate || !input.endDate || isEndDateBeforeStartDate(input.startDate, input.endDate)) {
    throw new Error('End date cannot be earlier than start date.');
  }

  const tripDays = generateTripDays(
    input.startDate,
    input.endDate,
    template.daysMeta.map((m) => ({
      date: '',
      label: m.label,
      summary: m.summary,
    }))
  );
  const maxDayIdx = Math.max(0, tripDays.length - 1);

  const normalizedStops = normalizeTemplateStops(
    template.stops,
    template.durationDays
  );

  // Preserve stop order within each day after recalculating dayIndex
  const perDayCount = new Map<number, number>();
  const stops: ItineraryStop[] = normalizedStops.map((st) => {
    const targetDayIndex = Math.min(maxDayIdx, Math.max(0, st.dayNumber - 1));
    const nextOrder = perDayCount.get(targetDayIndex) ?? 0;
    perDayCount.set(targetDayIndex, nextOrder + 1);
    return {
      id: makeId('stop'),
      dayIndex: targetDayIndex,
      order: nextOrder,
      title: st.name,
      category: st.category,
      address: st.address,
      arrivalTime: st.arrivalTime,
      departureTime: st.departureTime,
      notes: st.notes,
      lat: st.lat,
      lng: st.lng,
      transitToNext: st.transitToNext ? { ...st.transitToNext } : undefined,
    };
  });

  const baseBudget =
    input.budget !== null && input.budget !== undefined && input.budget >= 0
      ? input.budget
      : template.estimatedBudget && template.estimatedBudget > 0
      ? convertCurrency(
          template.estimatedBudget,
          template.baseCurrency,
          input.baseCurrency
        )
      : 2000;

  const uniqueMemberIds = Array.from(
    new Set([input.currentUserId, ...input.memberIds].filter(Boolean))
  );

  return {
    id: makeId('trip'),
    title: input.title.trim(),
    subtitle:
      template.description?.trim() || `Created from template "${template.name}"`,
    region:
      input.destination.trim() || template.destination || 'Custom Destination',
    mapTheme: template.mapTheme,
    startDate: tripDays[0].date,
    endDate: tripDays[tripDays.length - 1].date,
    status: 'planning',
    baseCurrency: input.baseCurrency,
    budget: baseBudget,
    memberIds: uniqueMemberIds,
    createdBy: input.currentUserId,
    accentColor: '#3B5BDB',
    days: tripDays,
    stops,
    logistics: (template.reusableLogistics ?? []).map((item) => ({
      id: makeId('log'),
      type: item.type,
      direction: item.direction,
      title: item.title,
      provider: item.provider,
      code: '',
      confirmationNumber: '',
      startDateTime: '',
      endDateTime: '',
      origin: item.origin,
      destination: item.destination,
      status: 'Pending',
    })),
    checklist: [],
  };
}

/**
 * Adapts a TripTemplate into a read-only Trip object for previewing inside
 * InteractiveRouteMap and ItineraryTimeline without duplicating UI code.
 */
export function templateToPreviewTrip(template: TripTemplate): Trip {
  const startDate = '2027-01-01';
  const endDate = addDaysToIsoDate(startDate, Math.max(0, template.durationDays - 1));
  const days = generateTripDays(
    startDate,
    endDate,
    template.daysMeta.map((m) => ({
      date: '',
      label: m.label,
      summary: m.summary,
    }))
  );

  const normalizedStops = normalizeTemplateStops(
    template.stops,
    template.durationDays
  );

  return {
    id: template.id,
    title: template.name,
    subtitle: template.description,
    region: template.destination,
    mapTheme: template.mapTheme,
    startDate,
    endDate,
    status: 'planning',
    baseCurrency: template.baseCurrency,
    budget: template.estimatedBudget ?? 0,
    memberIds: [template.ownerId],
    accentColor: '#3B5BDB',
    days,
    stops: normalizedStops.map((s, idx) => ({
      id: 'id' in s && typeof s.id === 'string' ? s.id : `preview-stop-${idx}`,
      dayIndex: Math.max(0, Math.min(days.length - 1, s.dayNumber - 1)),
      order: s.order,
      title: s.name,
      category: s.category,
      address: s.address,
      arrivalTime: s.arrivalTime,
      departureTime: s.departureTime,
      notes: s.stayDuration
        ? [s.notes, `Stay: ${s.stayDuration}`].filter(Boolean).join(' · ')
        : s.notes,
      lat: s.lat,
      lng: s.lng,
      transitToNext: s.transitToNext,
    })),
    logistics: [],
    checklist: [],
  };
}
