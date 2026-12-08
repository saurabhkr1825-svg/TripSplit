import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Eye,
  Globe,
  Lock,
  MapPin,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  CurrencyCode,
  StopCategory,
  TemplateVisibility,
  TravelMode,
  Trip,
  TripTemplate,
  TripTemplateDraft,
  TripTemplateStop,
} from '../../types';
import { CURRENCY_META } from '../../utils/currency';
import { computeRouteLeg, GeocodeResult } from '../../utils/geo';
import {
  computeStayDurationLabel,
  extractTemplateDraftFromTrip,
  normalizeTemplateStops,
  TEMPLATE_CATEGORIES,
  templateToPreviewTrip,
  validateTemplateDraft,
} from '../../utils/templates';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { InteractiveRouteMap } from './InteractiveRouteMap';
import { ItineraryTimeline } from './ItineraryTimeline';
import { LocationSearchInput } from './LocationSearchInput';

interface SaveTemplateModalProps {
  open: boolean;
  onClose: () => void;
  sourceTrip?: Trip | null;
  editingTemplate?: TripTemplate | null;
  onSaved?: (template: TripTemplate) => void;
}

type DraftStop = Omit<TripTemplateStop, 'id' | 'templateId'> & {
  localKey: string;
};

const STOP_CATEGORIES: { id: StopCategory; label: string }[] = [
  { id: 'sightseeing', label: 'Sightseeing' },
  { id: 'stay', label: 'Stay' },
  { id: 'food', label: 'Dining' },
  { id: 'transit', label: 'Transit' },
  { id: 'activity', label: 'Activity' },
];

const TRAVEL_MODES: { id: TravelMode; label: string }[] = [
  { id: 'drive', label: 'Drive' },
  { id: 'train', label: 'Train' },
  { id: 'flight', label: 'Flight' },
  { id: 'ferry', label: 'Ferry' },
  { id: 'walk', label: 'Walk' },
  { id: 'transit', label: 'Transit' },
];

function createEmptyDraft(preferredCurrency: CurrencyCode): TripTemplateDraft {
  return {
    sourceTripId: null,
    name: '',
    description: '',
    destination: '',
    category: 'Custom',
    mapTheme: 'coastal',
    baseCurrency: preferredCurrency,
    estimatedBudget: null,
    durationDays: 3,
    visibility: 'private',
    daysMeta: [
      { label: 'Day 1', summary: 'Arrival & orientation' },
      { label: 'Day 2', summary: 'Main highlights' },
      { label: 'Day 3', summary: 'Departure' },
    ],
    reusableLogistics: [],
    stops: [],
  };
}

export const SaveTemplateModal: React.FC<SaveTemplateModalProps> = ({
  open,
  onClose,
  sourceTrip = null,
  editingTemplate = null,
  onSaved,
}) => {
  const {
    currentUserId,
    preferredCurrency,
    saveCustomTemplate,
    updateCustomTemplate,
  } = useApp();

  const isEditing = Boolean(editingTemplate);

  const [modeTab, setModeTab] = useState<'edit' | 'preview'>('edit');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [destination, setDestination] = useState('');
  const [category, setCategory] = useState<string>('Custom');
  const [mapTheme, setMapTheme] = useState<Trip['mapTheme']>('coastal');
  const [baseCurrency, setBaseCurrency] =
    useState<CurrencyCode>(preferredCurrency);
  const [budgetStr, setBudgetStr] = useState('');
  const [durationDaysStr, setDurationDaysStr] = useState('3');
  const [visibility, setVisibility] = useState<TemplateVisibility>('private');
  const [daysMeta, setDaysMeta] = useState<{ label: string; summary: string }[]>(
    []
  );
  const [reusableLogistics, setReusableLogistics] = useState<
    TripTemplateDraft['reusableLogistics']
  >([]);
  const [stops, setStops] = useState<DraftStop[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState('');

  // Stop editor sub-form
  const [stopFormOpen, setStopFormOpen] = useState(false);
  const [editingStopKey, setEditingStopKey] = useState<string | null>(null);
  const [stopName, setStopName] = useState('');
  const [stopAddress, setStopAddress] = useState('');
  const [stopDay, setStopDay] = useState(1);
  const [stopCategory, setStopCategory] =
    useState<StopCategory>('sightseeing');
  const [stopArrival, setStopArrival] = useState('10:00');
  const [stopDeparture, setStopDeparture] = useState('12:00');
  const [stopStayDuration, setStopStayDuration] = useState('2h');
  const [stopLatStr, setStopLatStr] = useState('');
  const [stopLngStr, setStopLngStr] = useState('');
  const [stopNotes, setStopNotes] = useState('');
  const [stopTravelMode, setStopTravelMode] = useState<TravelMode>('drive');
  const [stopError, setStopError] = useState('');

  // Preview tab controls
  const [previewDay, setPreviewDay] = useState<number | 'all'>('all');
  const [previewActiveStopId, setPreviewActiveStopId] = useState<string | null>(
    null
  );

  const wasOpenRef = useRef(false);
  const lastTargetKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      lastTargetKeyRef.current = null;
      return;
    }
    const targetKey = editingTemplate?.id ?? sourceTrip?.id ?? '__new__';
    if (wasOpenRef.current && lastTargetKeyRef.current === targetKey) {
      return;
    }
    wasOpenRef.current = true;
    lastTargetKeyRef.current = targetKey;

    let draft: TripTemplateDraft;
    if (editingTemplate) {
      draft = {
        sourceTripId: editingTemplate.sourceTripId ?? null,
        name: editingTemplate.name,
        description: editingTemplate.description,
        destination: editingTemplate.destination,
        category: editingTemplate.category,
        mapTheme: editingTemplate.mapTheme,
        baseCurrency: editingTemplate.baseCurrency,
        estimatedBudget: editingTemplate.estimatedBudget ?? null,
        durationDays: editingTemplate.durationDays,
        visibility: editingTemplate.visibility,
        daysMeta: editingTemplate.daysMeta,
        reusableLogistics: editingTemplate.reusableLogistics,
        stops: editingTemplate.stops.map((s) => ({
          dayNumber: s.dayNumber,
          order: s.order,
          name: s.name,
          category: s.category,
          address: s.address,
          arrivalTime: s.arrivalTime,
          departureTime: s.departureTime,
          stayDuration: s.stayDuration,
          notes: s.notes,
          lat: s.lat,
          lng: s.lng,
          transitToNext: s.transitToNext,
        })),
      };
    } else if (sourceTrip) {
      draft = extractTemplateDraftFromTrip(sourceTrip);
    } else {
      draft = createEmptyDraft(preferredCurrency);
    }

    setModeTab('edit');
    setName(draft.name);
    setDescription(draft.description);
    setDestination(draft.destination);
    setCategory(draft.category || 'Custom');
    setMapTheme(draft.mapTheme);
    setBaseCurrency(draft.baseCurrency);
    setBudgetStr(
      draft.estimatedBudget !== null && draft.estimatedBudget !== undefined
        ? String(draft.estimatedBudget)
        : ''
    );
    setDurationDaysStr(String(draft.durationDays));
    setVisibility(draft.visibility);
    setDaysMeta(draft.daysMeta);
    setReusableLogistics(draft.reusableLogistics);
    setStops(
      draft.stops.map((s, idx) => ({
        ...s,
        localKey: `draft-stop-${idx}-${s.name}`,
      }))
    );
    setStopFormOpen(false);
    setEditingStopKey(null);
    setStopError('');
    setError('');
    setSubmitting(false);
    submittingRef.current = false;
    setPreviewDay('all');
    setPreviewActiveStopId(null);
  }, [open, sourceTrip, editingTemplate, preferredCurrency]);

  const durationDays = Math.max(
    1,
    Math.min(60, Math.round(Number(durationDaysStr) || 1))
  );

  const normalizedDraft: TripTemplateDraft = useMemo(() => {
    const parsedBudget =
      budgetStr.trim() === '' ? null : Number(budgetStr);
    const cleanedStops = normalizeTemplateStops(
      stops.map(({ localKey: _k, ...rest }) => rest),
      durationDays
    );
    const syncedDaysMeta = Array.from({ length: durationDays }, (_, i) => ({
      label: daysMeta[i]?.label?.trim() || `Day ${i + 1}`,
      summary: daysMeta[i]?.summary?.trim() || `Day ${i + 1} itinerary`,
    }));

    return {
      sourceTripId:
        editingTemplate?.sourceTripId ?? sourceTrip?.id ?? null,
      name,
      description,
      destination,
      category,
      mapTheme,
      baseCurrency,
      estimatedBudget: parsedBudget,
      durationDays,
      visibility,
      daysMeta: syncedDaysMeta,
      reusableLogistics,
      stops: cleanedStops,
    };
  }, [
    editingTemplate?.sourceTripId,
    sourceTrip?.id,
    name,
    description,
    destination,
    category,
    mapTheme,
    baseCurrency,
    budgetStr,
    durationDays,
    visibility,
    daysMeta,
    reusableLogistics,
    stops,
  ]);

  const previewTrip = useMemo(() => {
    const syntheticTemplate: TripTemplate = {
      id: editingTemplate?.id ?? 'preview-template',
      ownerId: currentUserId || 'owner',
      ...normalizedDraft,
      stops: normalizedDraft.stops.map((s, idx) => ({
        ...s,
        id: `preview-stop-${idx}`,
        templateId: 'preview-template',
      })),
      createdAt: editingTemplate?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return templateToPreviewTrip(syntheticTemplate);
  }, [editingTemplate?.id, editingTemplate?.createdAt, currentUserId, normalizedDraft]);

  const resetStopEditor = () => {
    setEditingStopKey(null);
    setStopName('');
    setStopAddress('');
    setStopDay(1);
    setStopCategory('sightseeing');
    setStopArrival('10:00');
    setStopDeparture('12:00');
    setStopStayDuration('2h');
    setStopLatStr('');
    setStopLngStr('');
    setStopNotes('');
    setStopTravelMode('drive');
    setStopError('');
  };

  const openNewStopForm = () => {
    resetStopEditor();
    setStopFormOpen(true);
  };

  const openEditStopForm = (st: DraftStop) => {
    setEditingStopKey(st.localKey);
    setStopName(st.name);
    setStopAddress(st.address);
    setStopDay(st.dayNumber);
    setStopCategory(st.category);
    setStopArrival(st.arrivalTime);
    setStopDeparture(st.departureTime);
    setStopStayDuration(
      st.stayDuration ||
        computeStayDurationLabel(st.arrivalTime, st.departureTime)
    );
    setStopLatStr(st.lat !== undefined ? String(st.lat) : '');
    setStopLngStr(st.lng !== undefined ? String(st.lng) : '');
    setStopNotes(st.notes ?? '');
    setStopTravelMode(st.transitToNext?.mode ?? 'drive');
    setStopError('');
    setStopFormOpen(true);
  };

  const handleSelectPlace = (place: GeocodeResult) => {
    if (!stopName.trim()) {
      setStopName(place.shortName);
    }
    setStopAddress(place.displayName);
    setStopLatStr(place.lat.toFixed(5));
    setStopLngStr(place.lng.toFixed(5));
    setStopError('');
  };

  const handleSaveStop = async () => {
    if (!stopName.trim()) {
      setStopError('Stop name is required.');
      return;
    }

    const latTrim = stopLatStr.trim();
    const lngTrim = stopLngStr.trim();
    let lat: number | undefined;
    let lng: number | undefined;
    if (latTrim || lngTrim) {
      if (!latTrim || !lngTrim) {
        setStopError('Provide both latitude and longitude, or leave both blank.');
        return;
      }
      const parsedLat = Number(latTrim);
      const parsedLng = Number(lngTrim);
      if (
        !Number.isFinite(parsedLat) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        !Number.isFinite(parsedLng) ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        setStopError('Latitude must be [-90, 90] and longitude [-180, 180].');
        return;
      }
      lat = parsedLat;
      lng = parsedLng;
    }

    const clampedDay = Math.min(durationDays, Math.max(1, stopDay));
    const computedDuration =
      stopStayDuration.trim() ||
      computeStayDurationLabel(stopArrival, stopDeparture);

    const existingStop = editingStopKey
      ? stops.find((s) => s.localKey === editingStopKey)
      : undefined;

    const nextStop: DraftStop = {
      localKey:
        editingStopKey ??
        `draft-stop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dayNumber: clampedDay,
      order:
        existingStop?.order ??
        stops.filter((s) => s.dayNumber === clampedDay).length,
      name: stopName.trim(),
      category: stopCategory,
      address: stopAddress.trim(),
      arrivalTime: stopArrival || '10:00',
      departureTime: stopDeparture || '12:00',
      stayDuration: computedDuration,
      notes: stopNotes.trim() || undefined,
      lat,
      lng,
      transitToNext: {
        mode: stopTravelMode,
        durationLabel: existingStop?.transitToNext?.durationLabel ?? '—',
        distanceLabel: existingStop?.transitToNext?.distanceLabel ?? 'Leg',
        notes: existingStop?.transitToNext?.notes,
        isEstimate: true,
        source: existingStop?.transitToNext?.source ?? 'straight-line',
      },
    };

    const nextStops = editingStopKey
      ? stops.map((s) => (s.localKey === editingStopKey ? nextStop : s))
      : [...stops, nextStop];

    setStops(normalizeTemplateStops(nextStops, durationDays));
    setStopFormOpen(false);
    resetStopEditor();
  };

  const handleMoveStopWithinDay = (
    target: DraftStop,
    direction: 'up' | 'down'
  ) => {
    const dayStops = stops
      .filter((s) => s.dayNumber === target.dayNumber)
      .sort((a, b) => a.order - b.order);
    const idx = dayStops.findIndex((s) => s.localKey === target.localKey);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= dayStops.length) return;

    const reordered = [...dayStops];
    const [removed] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, removed);
    const updatedDayStops = reordered.map((s, i) => ({ ...s, order: i }));

    const merged = stops
      .filter((s) => s.dayNumber !== target.dayNumber)
      .concat(updatedDayStops);
    setStops(normalizeTemplateStops(merged, durationDays));
  };

  const handleStopDayChange = (localKey: string, nextDay: number) => {
    const safeDay = Math.min(durationDays, Math.max(1, nextDay));
    const nextStops = stops.map((s) =>
      s.localKey === localKey ? { ...s, dayNumber: safeDay, order: 999 } : s
    );
    setStops(normalizeTemplateStops(nextStops, durationDays));
  };

  const handleStopModeChange = async (localKey: string, mode: TravelMode) => {
    const ordered = normalizeTemplateStops(stops, durationDays);
    const idx = ordered.findIndex((s) => s.localKey === localKey);
    if (idx < 0) return;

    const current = ordered[idx];
    const next = ordered[idx + 1];

    let transit = {
      mode,
      durationLabel: current.transitToNext?.durationLabel ?? '—',
      distanceLabel: current.transitToNext?.distanceLabel ?? 'Leg',
      isEstimate: true as boolean,
      source: 'straight-line' as 'osrm' | 'straight-line' | 'manual',
    };

    if (
      next &&
      current.lat !== undefined &&
      current.lng !== undefined &&
      next.lat !== undefined &&
      next.lng !== undefined
    ) {
      const leg = await computeRouteLeg(
        { lat: current.lat, lng: current.lng },
        { lat: next.lat, lng: next.lng },
        mode
      );
      transit = {
        mode,
        durationLabel: leg.durationLabel,
        distanceLabel: leg.distanceLabel,
        isEstimate: leg.isEstimate,
        source: leg.source,
      };
    }

    setStops((prev) =>
      prev.map((s) =>
        s.localKey === localKey ? { ...s, transitToNext: transit } : s
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    const validationErr = validateTemplateDraft(normalizedDraft);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const saved = editingTemplate
        ? await updateCustomTemplate(editingTemplate.id, normalizedDraft)
        : await saveCustomTemplate(normalizedDraft);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save template. Please try again.'
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const sortedStops = useMemo(
    () => normalizeTemplateStops(stops, durationDays),
    [stops, durationDays]
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isEditing
          ? 'Edit Trip Template'
          : sourceTrip
          ? 'Save Trip as Template'
          : 'Create Custom Template'
      }
      subtitle={
        isEditing
          ? 'Updates apply only to this template and will not modify existing trips.'
          : 'Preserve reusable itinerary stops, coordinates, and travel modes without copying expenses or personal members.'
      }
      maxWidth="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Top Editor vs Preview Toggle */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1">
            <button
              type="button"
              onClick={() => setModeTab('edit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                modeTab === 'edit'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" />
              Template Details &amp; Stops
            </button>
            <button
              type="button"
              onClick={() => setModeTab('preview')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                modeTab === 'preview'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview Template ({sortedStops.length})
            </button>
          </div>

          <Badge variant="neutral">
            {visibility === 'public' ? 'Public' : 'Private'} · {durationDays}d
          </Badge>
        </div>

        <div className="rounded-xl bg-[#F8FAFF] border border-[#DBE4FF] px-3 py-2 text-[11px] text-[#334155] flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#3B5BDB]" />
          <span>
            Financial isolation guaranteed: expenses, splits, balances, settlements, invites, and personal member info are never copied into templates.
          </span>
        </div>

        {modeTab === 'preview' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-6">
                <ItineraryTimeline
                  trip={previewTrip}
                  selectedDayIndex={previewDay}
                  onSelectDay={setPreviewDay}
                  activeStopId={previewActiveStopId}
                  onSelectStop={setPreviewActiveStopId}
                  readOnly
                />
              </div>
              <div className="lg:col-span-6">
                <InteractiveRouteMap
                  trip={previewTrip}
                  selectedDayIndex={previewDay}
                  activeStopId={previewActiveStopId}
                  onSelectStop={setPreviewActiveStopId}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Template Metadata Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tpl-name"
                  className="block text-xs font-semibold text-[#334155] mb-1"
                >
                  Template Name *
                </label>
                <input
                  id="tpl-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError('');
                  }}
                  placeholder="e.g. Rajasthan Heritage Loop"
                  className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                />
              </div>

              <div>
                <label
                  htmlFor="tpl-destination"
                  className="block text-xs font-semibold text-[#334155] mb-1"
                >
                  Destination
                </label>
                <input
                  id="tpl-destination"
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="e.g. Rajasthan, India"
                  className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="tpl-description"
                className="block text-xs font-semibold text-[#334155] mb-1"
              >
                Description
              </label>
              <textarea
                id="tpl-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summarize the route highlights, pace, and ideal group size..."
                className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label
                  htmlFor="tpl-category"
                  className="block text-xs font-semibold text-[#334155] mb-1"
                >
                  Category
                </label>
                <select
                  id="tpl-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                >
                  {TEMPLATE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="tpl-duration"
                  className="block text-xs font-semibold text-[#334155] mb-1"
                >
                  Duration (Days)
                </label>
                <input
                  id="tpl-duration"
                  type="number"
                  min={1}
                  max={60}
                  value={durationDaysStr}
                  onChange={(e) => setDurationDaysStr(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                />
              </div>

              <div>
                <label
                  htmlFor="tpl-currency"
                  className="block text-xs font-semibold text-[#334155] mb-1"
                >
                  Currency
                </label>
                <select
                  id="tpl-currency"
                  value={baseCurrency}
                  onChange={(e) =>
                    setBaseCurrency(e.target.value as CurrencyCode)
                  }
                  className="w-full h-10 px-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                >
                  {Object.entries(CURRENCY_META).map(([code, meta]) => (
                    <option key={code} value={code}>
                      {code} ({meta.symbol})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="tpl-budget"
                  className="block text-xs font-semibold text-[#334155] mb-1"
                >
                  Est. Budget (Opt.)
                </label>
                <input
                  id="tpl-budget"
                  type="number"
                  min={0}
                  step="1"
                  value={budgetStr}
                  onChange={(e) => setBudgetStr(e.target.value)}
                  placeholder="Optional"
                  className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                />
              </div>
            </div>

            {/* Visibility */}
            <div>
              <span className="block text-xs font-semibold text-[#334155] mb-1.5">
                Visibility
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setVisibility('private')}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    visibility === 'private'
                      ? 'border-[#3B5BDB] bg-[#F8FAFF]'
                      : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Lock className="h-4 w-4 text-[#3B5BDB] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold text-[#0F172A]">Private</p>
                    <p className="text-[11px] text-[#64748B]">
                      Only visible to your account under RLS.
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility('public')}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    visibility === 'public'
                      ? 'border-[#059669] bg-[#ECFDF5]/60'
                      : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Globe className="h-4 w-4 text-[#059669] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold text-[#0F172A]">Public</p>
                    <p className="text-[11px] text-[#64748B]">
                      Read-only for signed-in TripSplit users; only you can edit/delete.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Template Stops Management */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h4 className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#3B5BDB]" />
                    Template Itinerary Stops ({sortedStops.length})
                  </h4>
                  <p className="text-[11px] text-[#64748B]">
                    Reorder stops, adjust day assignments, or update leg transport modes.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={openNewStopForm}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Stop
                </Button>
              </div>

              {stopFormOpen && (
                <div className="rounded-xl border border-[#CBD5E1] bg-white p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0F172A]">
                      {editingStopKey ? 'Edit Template Stop' : 'New Template Stop'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setStopFormOpen(false);
                        resetStopEditor();
                      }}
                      className="text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>

                  <LocationSearchInput
                    onSelectPlace={handleSelectPlace}
                    placeholder="Search stop via OpenStreetMap…"
                    initialQuery={stopAddress}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="tpl-stop-name"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Stop Name *
                      </label>
                      <input
                        id="tpl-stop-name"
                        type="text"
                        value={stopName}
                        onChange={(e) => {
                          setStopName(e.target.value);
                          setStopError('');
                        }}
                        placeholder="e.g. Hawa Mahal"
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tpl-stop-day"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Day
                      </label>
                      <select
                        id="tpl-stop-day"
                        value={Math.min(durationDays, stopDay)}
                        onChange={(e) => setStopDay(Number(e.target.value))}
                        className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-xs bg-white"
                      >
                        {Array.from({ length: durationDays }, (_, i) => i + 1).map(
                          (d) => (
                            <option key={d} value={d}>
                              Day {d}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label
                        htmlFor="tpl-stop-cat"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Category
                      </label>
                      <select
                        id="tpl-stop-cat"
                        value={stopCategory}
                        onChange={(e) =>
                          setStopCategory(e.target.value as StopCategory)
                        }
                        className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-xs bg-white"
                      >
                        {STOP_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="tpl-stop-arr"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Arrival
                      </label>
                      <input
                        id="tpl-stop-arr"
                        type="time"
                        value={stopArrival}
                        onChange={(e) => {
                          setStopArrival(e.target.value);
                          setStopStayDuration(
                            computeStayDurationLabel(
                              e.target.value,
                              stopDeparture
                            )
                          );
                        }}
                        className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tpl-stop-dep"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Departure
                      </label>
                      <input
                        id="tpl-stop-dep"
                        type="time"
                        value={stopDeparture}
                        onChange={(e) => {
                          setStopDeparture(e.target.value);
                          setStopStayDuration(
                            computeStayDurationLabel(stopArrival, e.target.value)
                          );
                        }}
                        className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tpl-stop-mode"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Leg Mode
                      </label>
                      <select
                        id="tpl-stop-mode"
                        value={stopTravelMode}
                        onChange={(e) =>
                          setStopTravelMode(e.target.value as TravelMode)
                        }
                        className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-xs bg-white"
                      >
                        {TRAVEL_MODES.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label
                        htmlFor="tpl-stop-addr"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Address
                      </label>
                      <input
                        id="tpl-stop-addr"
                        type="text"
                        value={stopAddress}
                        onChange={(e) => setStopAddress(e.target.value)}
                        placeholder="City or address"
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tpl-stop-lat"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Latitude (Opt.)
                      </label>
                      <input
                        id="tpl-stop-lat"
                        type="text"
                        value={stopLatStr}
                        onChange={(e) => setStopLatStr(e.target.value)}
                        placeholder="26.9239"
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tpl-stop-lng"
                        className="block text-[11px] font-semibold text-[#334155] mb-1"
                      >
                        Longitude (Opt.)
                      </label>
                      <input
                        id="tpl-stop-lng"
                        type="text"
                        value={stopLngStr}
                        onChange={(e) => setStopLngStr(e.target.value)}
                        placeholder="75.8267"
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="tpl-stop-notes"
                      className="block text-[11px] font-semibold text-[#334155] mb-1"
                    >
                      Notes &amp; Stay Duration ({stopStayDuration || 'Custom'})
                    </label>
                    <input
                      id="tpl-stop-notes"
                      type="text"
                      value={stopNotes}
                      onChange={(e) => setStopNotes(e.target.value)}
                      placeholder="Optional reusable stop notes"
                      className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs"
                    />
                  </div>

                  {stopError && (
                    <p className="text-[11px] font-medium text-[#E11D48]">
                      {stopError}
                    </p>
                  )}

                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      onClick={() => void handleSaveStop()}
                    >
                      {editingStopKey ? 'Update Stop' : 'Add to Template'}
                    </Button>
                  </div>
                </div>
              )}

              {sortedStops.length === 0 ? (
                <p className="text-xs text-[#64748B] text-center py-4">
                  No stops in this template yet. You can save an empty template or add stops above.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {sortedStops.map((st, idx) => {
                    const dayStops = sortedStops.filter(
                      (x) => x.dayNumber === st.dayNumber
                    );
                    const posInDay = dayStops.findIndex(
                      (x) => x.localKey === st.localKey
                    );
                    return (
                      <div
                        key={st.localKey}
                        className="rounded-xl border border-[#E2E8F0] bg-white p-2.5 flex items-center justify-between gap-2 flex-wrap"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-bold text-[#3B5BDB]">
                              #{idx + 1}
                            </span>
                            <span className="text-xs font-semibold text-[#0F172A] truncate">
                              {st.name}
                            </span>
                            <Badge variant="neutral">{st.category}</Badge>
                            {st.lat === undefined && (
                              <Badge variant="amber">No coords</Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                            Day {st.dayNumber} · {st.arrivalTime}–{st.departureTime}
                            {st.stayDuration ? ` (${st.stayDuration})` : ''}
                            {st.address ? ` · ${st.address}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 flex-wrap">
                          <select
                            aria-label={`Day for ${st.name}`}
                            value={st.dayNumber}
                            onChange={(e) =>
                              handleStopDayChange(
                                st.localKey,
                                Number(e.target.value)
                              )
                            }
                            className="h-7 text-[11px] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-1 text-[#475569]"
                          >
                            {Array.from(
                              { length: durationDays },
                              (_, i) => i + 1
                            ).map((d) => (
                              <option key={d} value={d}>
                                Day {d}
                              </option>
                            ))}
                          </select>

                          <select
                            aria-label={`Travel mode after ${st.name}`}
                            value={st.transitToNext?.mode ?? 'drive'}
                            onChange={(e) =>
                              void handleStopModeChange(
                                st.localKey,
                                e.target.value as TravelMode
                              )
                            }
                            className="h-7 text-[11px] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-1 text-[#475569]"
                          >
                            {TRAVEL_MODES.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            disabled={posInDay <= 0}
                            onClick={() => handleMoveStopWithinDay(st, 'up')}
                            aria-label={`Move ${st.name} up`}
                            className="p-1 rounded-md text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={posInDay >= dayStops.length - 1}
                            onClick={() => handleMoveStopWithinDay(st, 'down')}
                            aria-label={`Move ${st.name} down`}
                            className="p-1 rounded-md text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditStopForm(st)}
                            aria-label={`Edit ${st.name}`}
                            className="p-1 rounded-md text-[#64748B] hover:bg-[#F1F5F9] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setStops((prev) =>
                                normalizeTemplateStops(
                                  prev.filter((s) => s.localKey !== st.localKey),
                                  durationDays
                                )
                              )
                            }
                            aria-label={`Remove ${st.name}`}
                            className="p-1 rounded-md text-[#64748B] hover:text-[#E11D48] hover:bg-[#FFF1F2] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="text-xs font-medium text-[#E11D48] bg-[#FFF1F2] border border-[#FFE4E6] rounded-xl px-3 py-2"
          >
            {error}
          </p>
        )}

        <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            <BookmarkPlus className="h-4 w-4" />
            {submitting
              ? 'Saving Template…'
              : isEditing
              ? 'Save Template Changes'
              : 'Save Template'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
