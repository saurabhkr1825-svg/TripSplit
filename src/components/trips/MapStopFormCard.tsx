import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Navigation, Sparkles, X } from 'lucide-react';
import {
  ItineraryStop,
  StopCategory,
  TransitSegment,
  TravelMode,
  Trip,
} from '../../types';
import { Button } from '../ui/Button';
import {
  estimateStraightLineRoute,
  formatDistanceKm,
  formatDurationMinutes,
  hasValidCoordinates,
} from '../../utils/geo';
import {
  addMinutesToTimeString,
  computeStayDurationLabel,
  parseStayDurationMinutes,
} from '../../utils/templates';

interface MapStopFormCardProps {
  days: Trip['days'];
  selectedCoords: { lat: number; lng: number } | null;
  geocodingLoading: boolean;
  geocodeError: string | null;
  suggestedName?: string;
  suggestedAddress?: string;
  initialDayIndex?: number;
  editingStop?: ItineraryStop | null;
  onSave: (
    payload: Omit<ItineraryStop, 'id' | 'order'>,
    editingId?: string
  ) => void | Promise<void>;
  onCancel: () => void;
}

const CATEGORIES: { value: StopCategory; label: string }[] = [
  { value: 'stay', label: 'Accommodation / Stay' },
  { value: 'food', label: 'Food & Coffee' },
  { value: 'sightseeing', label: 'Sightseeing / Museum' },
  { value: 'transit', label: 'Station / Port / Airport' },
  { value: 'activity', label: 'Activity / Tour' },
];

const TRAVEL_MODES: { value: TravelMode; label: string }[] = [
  { value: 'walk', label: 'Walk' },
  { value: 'drive', label: 'Drive (OSRM road route)' },
  { value: 'transit', label: 'Public Transit' },
  { value: 'train', label: 'Train / Rail' },
  { value: 'ferry', label: 'Ferry' },
  { value: 'flight', label: 'Flight' },
];

export const MapStopFormCard: React.FC<MapStopFormCardProps> = ({
  days,
  selectedCoords,
  geocodingLoading,
  geocodeError,
  suggestedName,
  suggestedAddress,
  initialDayIndex = 0,
  editingStop = null,
  onSave,
  onCancel,
}) => {
  const safeInitialDay =
    days.length > 0 ? Math.min(Math.max(0, initialDayIndex), days.length - 1) : 0;

  const [title, setTitle] = useState('');
  const [address, setAddress] = useState('');
  const [dayIndex, setDayIndex] = useState(safeInitialDay);
  const [category, setCategory] = useState<StopCategory>('sightseeing');
  const [arrivalTime, setArrivalTime] = useState('10:00');
  const [departureTime, setDepartureTime] = useState('12:00');
  const [stayDuration, setStayDuration] = useState('2h');
  const [notes, setNotes] = useState('');
  const [nextMode, setNextMode] = useState<TravelMode>('walk');
  const [latStr, setLatStr] = useState('');
  const [lngStr, setLngStr] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Track whether the user has manually edited name/address for the current pin
  const titleEditedRef = useRef(false);
  const addressEditedRef = useRef(false);
  const lastCoordsKeyRef = useRef<string>('');
  const lastEditingIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const formRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedCoords || editingStop) {
      formRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedCoords?.lat, selectedCoords?.lng, editingStop?.id]);

  useEffect(() => {
    if (editingStop) {
      if (lastEditingIdRef.current !== editingStop.id) {
        lastEditingIdRef.current = editingStop.id;
        lastCoordsKeyRef.current = '';
        titleEditedRef.current = true;
        addressEditedRef.current = true;
        setTitle(editingStop.title);
        setAddress(editingStop.address);
        setDayIndex(editingStop.dayIndex);
        setCategory(editingStop.category);
        setArrivalTime(editingStop.arrivalTime);
        setDepartureTime(editingStop.departureTime);
        setStayDuration(
          computeStayDurationLabel(editingStop.arrivalTime, editingStop.departureTime) ||
            '2h'
        );
        setNotes(editingStop.notes ?? '');
        setNextMode(editingStop.transitToNext?.mode ?? 'walk');
        setLatStr(
          typeof editingStop.lat === 'number' ? editingStop.lat.toFixed(6) : ''
        );
        setLngStr(
          typeof editingStop.lng === 'number' ? editingStop.lng.toFixed(6) : ''
        );
        setError('');
      }
      return;
    }

    lastEditingIdRef.current = null;
    if (!selectedCoords) {
      lastCoordsKeyRef.current = '';
      return;
    }

    const nextKey = `${selectedCoords.lat.toFixed(6)},${selectedCoords.lng.toFixed(6)}`;
    if (lastCoordsKeyRef.current !== nextKey) {
      lastCoordsKeyRef.current = nextKey;
      titleEditedRef.current = false;
      addressEditedRef.current = false;
      setTitle(suggestedName?.trim() || '');
      setAddress(suggestedAddress?.trim() || '');
      setDayIndex(safeInitialDay);
      setCategory('sightseeing');
      setArrivalTime('10:00');
      setDepartureTime('12:00');
      setStayDuration('2h');
      setNotes('');
      setNextMode('walk');
      setLatStr(selectedCoords.lat.toFixed(6));
      setLngStr(selectedCoords.lng.toFixed(6));
      setError('');
    }
  }, [editingStop, selectedCoords, safeInitialDay, suggestedName, suggestedAddress]);

  // Apply late-arriving reverse geocode suggestions if user hasn't typed their own values yet
  useEffect(() => {
    if (editingStop || !selectedCoords) return;
    if (suggestedName && !titleEditedRef.current) {
      setTitle(suggestedName);
    }
    if (suggestedAddress && !addressEditedRef.current) {
      setAddress(suggestedAddress);
    }
  }, [suggestedName, suggestedAddress, editingStop, selectedCoords]);

  const handleArrivalChange = (val: string) => {
    setArrivalTime(val);
    const derived = computeStayDurationLabel(val, departureTime);
    if (derived) setStayDuration(derived);
  };

  const handleDepartureChange = (val: string) => {
    setDepartureTime(val);
    const derived = computeStayDurationLabel(arrivalTime, val);
    if (derived) setStayDuration(derived);
  };

  const handleStayDurationChange = (val: string) => {
    setStayDuration(val);
    const mins = parseStayDurationMinutes(val);
    if (mins !== null) {
      const updatedDep = addMinutesToTimeString(arrivalTime, mins);
      if (updatedDep) setDepartureTime(updatedDep);
    }
  };

  const handleSave = async () => {
    if (savingRef.current || saving) return;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Please enter a stop name.');
      return;
    }

    const parsedLat = Number(latStr);
    const parsedLng = Number(lngStr);
    if (
      !latStr.trim() ||
      !lngStr.trim() ||
      !Number.isFinite(parsedLat) ||
      !Number.isFinite(parsedLng) ||
      !hasValidCoordinates({ lat: parsedLat, lng: parsedLng })
    ) {
      setError('Valid latitude (-90..90) and longitude (-180..180) are required.');
      return;
    }

    let normalizedDep = departureTime;
    const durationMins = parseStayDurationMinutes(stayDuration);
    if (!normalizedDep && durationMins !== null) {
      normalizedDep = addMinutesToTimeString(arrivalTime, durationMins) || '12:00';
    }

    const initialEst = estimateStraightLineRoute(
      { lat: parsedLat, lng: parsedLng },
      { lat: parsedLat, lng: parsedLng },
      nextMode
    );
    const transitToNext: TransitSegment =
      editingStop && editingStop.transitToNext?.mode === nextMode
        ? editingStop.transitToNext
        : {
            mode: nextMode,
            durationLabel: formatDurationMinutes(initialEst.durationMin),
            distanceLabel: formatDistanceKm(initialEst.distanceKm),
            isEstimate: true,
            source: 'straight-line',
          };

    const noteParts = [notes.trim()];
    const cleanNotes = noteParts.filter(Boolean).join('\n') || undefined;

    setError('');
    savingRef.current = true;
    setSaving(true);
    try {
      await onSave(
        {
          dayIndex: Math.min(Math.max(0, dayIndex), Math.max(0, days.length - 1)),
          title: cleanTitle,
          category,
          address:
            address.trim() ||
            `${parsedLat.toFixed(5)}, ${parsedLng.toFixed(5)}`,
          arrivalTime: arrivalTime || '10:00',
          departureTime: normalizedDep || '12:00',
          notes: cleanNotes,
          confirmationCode: editingStop?.confirmationCode,
          lat: parsedLat,
          lng: parsedLng,
          transitToNext,
        },
        editingStop?.id
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void handleSave();
    }
  };

  return (
    <div
      ref={formRef}
      data-testid="map-stop-form-card"
      className="bg-white rounded-xl border border-[#EA580C]/30 shadow-md p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#FFF7ED] border border-[#FDBA74] text-[#EA580C] flex items-center justify-center shrink-0">
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-[#0F172A]">
              {editingStop ? `Edit Map Stop: ${editingStop.title}` : 'Configure Selected Map Stop'}
            </h4>
            <p className="text-[11px] text-[#64748B]">
              {editingStop
                ? 'Update stop details, day assignment, or coordinates'
                : 'Coordinates captured from map click — review and save to itinerary'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel Selection"
          className="text-xs font-medium text-[#64748B] hover:text-[#0F172A] px-2 py-1 rounded-md hover:bg-[#F1F5F9] inline-flex items-center gap-1 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          Cancel Selection
        </button>
      </div>

      {geocodingLoading && (
        <div className="flex items-center gap-2 rounded-lg bg-[#F0FDFA] border border-[#99F6E4] px-3 py-2 text-xs text-[#0F766E]">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Looking up place name &amp; address via OpenStreetMap Nominatim...</span>
        </div>
      )}

      {!geocodingLoading && geocodeError && (
        <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-xs text-[#92400E]">
          {geocodeError}
        </div>
      )}

      {!geocodingLoading && !geocodeError && !editingStop && suggestedName && (
        <div className="flex items-center gap-1.5 text-[11px] text-[#0D9488] font-medium">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>Auto-filled from Nominatim reverse geocoding (editable below)</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="map-stop-title"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Stop Name *
          </label>
          <input
            id="map-stop-title"
            type="text"
            value={title}
            onChange={(e) => {
              titleEditedRef.current = true;
              setTitle(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            placeholder="e.g. Hawa Mahal"
            className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </div>

        <div>
          <label
            htmlFor="map-stop-category"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Stop Category
          </label>
          <select
            id="map-stop-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as StopCategory)}
            onKeyDown={handleKeyDown}
            className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] bg-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="map-stop-address"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Address
          </label>
          <input
            id="map-stop-address"
            type="text"
            value={address}
            onChange={(e) => {
              addressEditedRef.current = true;
              setAddress(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Street, city, landmark"
            className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </div>

        <div>
          <label
            htmlFor="map-stop-day"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Day Assignment
          </label>
          <select
            id="map-stop-day"
            value={dayIndex}
            onChange={(e) => setDayIndex(Number(e.target.value))}
            onKeyDown={handleKeyDown}
            className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] bg-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          >
            {days.map((d, i) => (
              <option key={d.date || i} value={i}>
                {d.label} ({d.date})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label
            htmlFor="map-stop-arr"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Arrival Time
          </label>
          <input
            id="map-stop-arr"
            type="time"
            value={arrivalTime}
            onChange={(e) => handleArrivalChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-sm tabular-nums text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </div>

        <div>
          <label
            htmlFor="map-stop-dep"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Departure Time
          </label>
          <input
            id="map-stop-dep"
            type="time"
            value={departureTime}
            onChange={(e) => handleDepartureChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-sm tabular-nums text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </div>

        <div>
          <label
            htmlFor="map-stop-duration"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Stay Duration
          </label>
          <input
            id="map-stop-duration"
            type="text"
            value={stayDuration}
            onChange={(e) => handleStayDurationChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="e.g. 2h, 90m"
            className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </div>

        <div>
          <label
            htmlFor="map-stop-mode"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Next Leg Mode
          </label>
          <select
            id="map-stop-mode"
            value={nextMode}
            onChange={(e) => setNextMode(e.target.value as TravelMode)}
            onKeyDown={handleKeyDown}
            className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] bg-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          >
            {TRAVEL_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
        <div>
          <label
            htmlFor="map-stop-lat"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Latitude
          </label>
          <input
            id="map-stop-lat"
            type="number"
            step="any"
            value={latStr}
            onChange={(e) => setLatStr(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </div>

        <div>
          <label
            htmlFor="map-stop-lng"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Longitude
          </label>
          <input
            id="map-stop-lng"
            type="number"
            step="any"
            value={lngStr}
            onChange={(e) => setLngStr(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </div>

        <div className="col-span-2 sm:col-span-1">
          <label
            htmlFor="map-stop-notes"
            className="block text-[11px] font-medium text-[#475569] mb-1"
          >
            Notes
          </label>
          <input
            id="map-stop-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Tickets, tips, reminders"
            className="w-full h-8 px-2.5 rounded-lg border border-[#E2E8F0] text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </div>
      </div>

      {error && (
        <p className="text-xs text-[#E11D48] font-medium">{error}</p>
      )}

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0]">
        <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
          <Navigation className="w-3 h-3 text-[#0D9488]" />
          {latStr && lngStr ? `${Number(latStr).toFixed(4)}, ${Number(lngStr).toFixed(4)}` : 'Pick on map'}
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving...' : editingStop ? 'Save Stop Changes' : 'Save Stop'}
          </Button>
        </div>
      </div>
    </div>
  );
};
