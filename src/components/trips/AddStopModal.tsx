import React, { useEffect, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ItineraryStop, StopCategory, TravelMode, Trip } from '../../types';
import { GeocodeResult, hasValidCoordinates } from '../../utils/geo';
import {
  addMinutesToTimeString,
  computeStayDurationLabel,
  parseStayDurationMinutes,
} from '../../utils/templates';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { LocationSearchInput } from './LocationSearchInput';

interface AddStopModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  defaultDayIndex: number;
  editingStop?: ItineraryStop | null;
  onSaveStop?: (stop: Omit<ItineraryStop, 'id' | 'order'>, editingId?: string) => void;
}

export const AddStopModal: React.FC<AddStopModalProps> = ({
  open,
  onClose,
  trip,
  defaultDayIndex,
  editingStop = null,
  onSaveStop,
}) => {
  const { addItineraryStop, updateItineraryStop, isCloudMode } = useApp();
  const isEditing = Boolean(editingStop);

  const [title, setTitle] = useState('');
  const [dayIndex, setDayIndex] = useState(defaultDayIndex);
  const [category, setCategory] = useState<StopCategory>('sightseeing');
  const [address, setAddress] = useState('');
  const [latStr, setLatStr] = useState('');
  const [lngStr, setLngStr] = useState('');
  const [arrivalTime, setArrivalTime] = useState('10:00');
  const [departureTime, setDepartureTime] = useState('12:00');
  const [stayDuration, setStayDuration] = useState('2h');
  const [confirmationCode, setConfirmationCode] = useState('');
  const [notes, setNotes] = useState('');
  const [nextMode, setNextMode] = useState<TravelMode>('walk');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Synchronize defaultDayIndex and editingStop fields whenever modal opens
  useEffect(() => {
    if (!open) return;
    if (editingStop) {
      setTitle(editingStop.title);
      setDayIndex(editingStop.dayIndex);
      setCategory(editingStop.category);
      setAddress(editingStop.address);
      setLatStr(
        typeof editingStop.lat === 'number' ? String(editingStop.lat) : ''
      );
      setLngStr(
        typeof editingStop.lng === 'number' ? String(editingStop.lng) : ''
      );
      setArrivalTime(editingStop.arrivalTime);
      setDepartureTime(editingStop.departureTime);
      setStayDuration(
        computeStayDurationLabel(editingStop.arrivalTime, editingStop.departureTime) ||
          '2h'
      );
      setConfirmationCode(editingStop.confirmationCode ?? '');
      setNotes(editingStop.notes ?? '');
      setNextMode(editingStop.transitToNext?.mode ?? 'walk');
    } else {
      const clampedDay = Math.max(
        0,
        Math.min(Math.max(0, trip.days.length - 1), defaultDayIndex)
      );
      setTitle('');
      setDayIndex(clampedDay);
      setCategory('sightseeing');
      setAddress('');
      setLatStr('');
      setLngStr('');
      setArrivalTime('10:00');
      setDepartureTime('12:00');
      setStayDuration('2h');
      setConfirmationCode('');
      setNotes('');
      setNextMode('walk');
    }
    setError('');
    setSubmitting(false);
    submittingRef.current = false;
  }, [open, defaultDayIndex, editingStop, trip.days.length]);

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

  const handleSelectPlace = (place: GeocodeResult) => {
    if (!title.trim()) {
      setTitle(place.shortName);
    }
    setAddress(place.displayName);
    setLatStr(place.lat.toFixed(6));
    setLngStr(place.lng.toFixed(6));
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (submittingRef.current || submitting) return;
    if (!title.trim()) {
      setError('Please enter a stop or destination name.');
      return;
    }

    const hasLatInput = latStr.trim() !== '';
    const hasLngInput = lngStr.trim() !== '';
    if (hasLatInput !== hasLngInput) {
      setError('Provide both latitude and longitude, or leave both empty.');
      return;
    }

    let parsedLat: number | undefined;
    let parsedLng: number | undefined;
    if (hasLatInput && hasLngInput) {
      const latNum = Number(latStr);
      const lngNum = Number(lngStr);
      if (!hasValidCoordinates({ lat: latNum, lng: lngNum })) {
        setError(
          'Coordinates must be valid numbers (Latitude -90..90, Longitude -180..180).'
        );
        return;
      }
      parsedLat = Number(latNum.toFixed(6));
      parsedLng = Number(lngNum.toFixed(6));
    }

    const payload: Omit<ItineraryStop, 'id' | 'order'> = {
      dayIndex,
      title: title.trim(),
      category,
      address: address.trim() || trip.region,
      lat: parsedLat,
      lng: parsedLng,
      arrivalTime,
      departureTime,
      confirmationCode: confirmationCode.trim() || undefined,
      notes: notes.trim() || undefined,
      transitToNext:
        editingStop && editingStop.transitToNext
          ? { ...editingStop.transitToNext, mode: nextMode }
          : {
              mode: nextMode,
              durationLabel: '~20 min',
              distanceLabel: '~4.0 km',
              isEstimate: true,
              source: 'straight-line',
            },
    };

    if (onSaveStop) {
      onSaveStop(payload, editingStop?.id);
      onClose();
      return;
    }

    if (!isCloudMode) {
      if (editingStop) {
        void updateItineraryStop(trip.id, editingStop.id, payload);
      } else {
        void addItineraryStop(trip.id, payload);
      }
      onClose();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      if (editingStop) {
        const ok = await updateItineraryStop(trip.id, editingStop.id, payload);
        if (ok) {
          onClose();
        } else {
          setError('Unable to update stop. Please try again.');
        }
      } else {
        const saved = await addItineraryStop(trip.id, payload);
        if (saved) {
          onClose();
        } else {
          setError('Unable to save stop. Please try again.');
        }
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? 'Edit Itinerary Stop' : 'Add Itinerary Stop'}
      subtitle={
        isEditing ? `Updating stop in ${trip.title}` : `Adding to ${trip.title}`
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <LocationSearchInput
          onSelectPlace={handleSelectPlace}
          initialQuery=""
        />

        <div>
          <label
            htmlFor="stop-title"
            className="block text-xs font-semibold text-[#334155] mb-1.5"
          >
            Place or Activity Name *
          </label>
          <input
            id="stop-title"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError('');
            }}
            placeholder="e.g. Ravello Duomo or Gateway of India"
            aria-invalid={Boolean(error)}
            className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="stop-day"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Trip Day
            </label>
            <select
              id="stop-day"
              value={dayIndex}
              onChange={(e) => setDayIndex(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              {trip.days.map((d, i) => (
                <option key={d.date} value={i}>
                  {d.label} ({d.date})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="stop-cat"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Category
            </label>
            <select
              id="stop-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as StopCategory)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              <option value="sightseeing">Sightseeing</option>
              <option value="food">Dining</option>
              <option value="stay">Stay / Hotel</option>
              <option value="transit">Transit</option>
              <option value="activity">Activity</option>
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="stop-address"
            className="block text-xs font-semibold text-[#334155] mb-1.5"
          >
            Address or Location
          </label>
          <input
            id="stop-address"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street, neighborhood, or terminal"
            className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>

        {/* Coordinates Section */}
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#334155]">
              <MapPin className="h-3.5 w-3.5 text-[#3B5BDB]" />
              Map Coordinates (optional)
            </span>
            {(latStr || lngStr) && (
              <button
                type="button"
                onClick={() => {
                  setLatStr('');
                  setLngStr('');
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] hover:text-[#E11D48] cursor-pointer"
              >
                <X className="h-3 w-3" />
                Clear pin
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="stop-lat"
                className="block text-[11px] font-medium text-[#64748B] mb-1"
              >
                Latitude
              </label>
              <input
                id="stop-lat"
                type="number"
                step="any"
                min="-90"
                max="90"
                value={latStr}
                onChange={(e) => {
                  setLatStr(e.target.value);
                  setError('');
                }}
                placeholder="e.g. 18.9220"
                className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
            </div>
            <div>
              <label
                htmlFor="stop-lng"
                className="block text-[11px] font-medium text-[#64748B] mb-1"
              >
                Longitude
              </label>
              <input
                id="stop-lng"
                type="number"
                step="any"
                min="-180"
                max="180"
                value={lngStr}
                onChange={(e) => {
                  setLngStr(e.target.value);
                  setError('');
                }}
                placeholder="e.g. 72.8347"
                className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label
              htmlFor="stop-arr"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Arrival
            </label>
            <input
              id="stop-arr"
              type="time"
              value={arrivalTime}
              onChange={(e) => handleArrivalChange(e.target.value)}
              className="w-full h-10 px-2.5 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div>
            <label
              htmlFor="stop-dep"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Departure
            </label>
            <input
              id="stop-dep"
              type="time"
              value={departureTime}
              onChange={(e) => handleDepartureChange(e.target.value)}
              className="w-full h-10 px-2.5 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div>
            <label
              htmlFor="stop-duration"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Stay Duration
            </label>
            <input
              id="stop-duration"
              type="text"
              value={stayDuration}
              onChange={(e) => handleStayDurationChange(e.target.value)}
              placeholder="2h, 90m"
              className="w-full h-10 px-2.5 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div>
            <label
              htmlFor="stop-mode"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Travel Mode
            </label>
            <select
              id="stop-mode"
              value={nextMode}
              onChange={(e) => setNextMode(e.target.value as TravelMode)}
              className="w-full h-10 px-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              <option value="walk">Walk</option>
              <option value="train">Train</option>
              <option value="ferry">Ferry</option>
              <option value="drive">Drive</option>
              <option value="transit">Transit</option>
              <option value="flight">Flight</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="stop-conf"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Booking / Confirmation #
            </label>
            <input
              id="stop-conf"
              type="text"
              value={confirmationCode}
              onChange={(e) => setConfirmationCode(e.target.value)}
              placeholder="Optional (e.g. BK-402)"
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div>
            <label
              htmlFor="stop-notes"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Notes
            </label>
            <input
              id="stop-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Tips, tickets, or meeting spot"
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-[#E11D48]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0]">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting
              ? 'Saving...'
              : isEditing
              ? 'Save Stop Changes'
              : 'Add to Itinerary'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
