import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { ItineraryStop, StopCategory, TravelMode, Trip } from '../../types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface AddStopModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  defaultDayIndex: number;
  editingStop?: ItineraryStop | null;
}

export const AddStopModal: React.FC<AddStopModalProps> = ({
  open,
  onClose,
  trip,
  defaultDayIndex,
  editingStop = null,
}) => {
  const { addItineraryStop, updateItineraryStop } = useApp();
  const isEditing = Boolean(editingStop);

  const [title, setTitle] = useState('');
  const [dayIndex, setDayIndex] = useState(defaultDayIndex);
  const [category, setCategory] = useState<StopCategory>('sightseeing');
  const [address, setAddress] = useState('');
  const [arrivalTime, setArrivalTime] = useState('10:00');
  const [departureTime, setDepartureTime] = useState('12:00');
  const [confirmationCode, setConfirmationCode] = useState('');
  const [notes, setNotes] = useState('');
  const [nextMode, setNextMode] = useState<TravelMode>('walk');
  const [error, setError] = useState('');

  // Synchronize defaultDayIndex and editingStop fields whenever modal opens
  useEffect(() => {
    if (!open) return;
    if (editingStop) {
      setTitle(editingStop.title);
      setDayIndex(editingStop.dayIndex);
      setCategory(editingStop.category);
      setAddress(editingStop.address);
      setArrivalTime(editingStop.arrivalTime);
      setDepartureTime(editingStop.departureTime);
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
      setArrivalTime('10:00');
      setDepartureTime('12:00');
      setConfirmationCode('');
      setNotes('');
      setNextMode('walk');
    }
    setError('');
  }, [open, defaultDayIndex, editingStop, trip.days.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Please enter a stop or destination name.');
      return;
    }

    if (editingStop) {
      const prevTransit = editingStop.transitToNext;
      updateItineraryStop(trip.id, editingStop.id, {
        dayIndex,
        title: title.trim(),
        category,
        address: address.trim() || trip.region,
        arrivalTime,
        departureTime,
        confirmationCode: confirmationCode.trim() || undefined,
        notes: notes.trim() || undefined,
        transitToNext: prevTransit
          ? { ...prevTransit, mode: nextMode }
          : {
              mode: nextMode,
              durationLabel: '22 min',
              distanceLabel: '3.4 km',
            },
      });
      onClose();
      return;
    }

    addItineraryStop(trip.id, {
      dayIndex,
      title: title.trim(),
      category,
      address: address.trim() || trip.region,
      arrivalTime,
      departureTime,
      confirmationCode: confirmationCode.trim() || undefined,
      notes: notes.trim() || undefined,
      mapX: Math.round(20 + Math.random() * 62),
      mapY: Math.round(22 + Math.random() * 54),
      transitToNext: {
        mode: nextMode,
        durationLabel: '22 min',
        distanceLabel: '3.4 km',
      },
    });

    onClose();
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
            placeholder="e.g. Ravello Duomo or Café del Corso"
            aria-invalid={Boolean(error)}
            className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
          {error && <p className="text-xs text-[#E11D48] mt-1">{error}</p>}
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

        <div className="grid grid-cols-3 gap-3">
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
              onChange={(e) => setArrivalTime(e.target.value)}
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
              onChange={(e) => setDepartureTime(e.target.value)}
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

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0]">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            {isEditing ? 'Save Stop Changes' : 'Add to Itinerary'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
