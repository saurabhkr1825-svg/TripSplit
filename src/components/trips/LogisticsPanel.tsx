import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  Car,
  CheckSquare,
  Package,
  Pencil,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Ship,
  Square,
  Train,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { TravelLogistics, Trip } from '../../types';
import { getMemberById } from '../../utils/settlements';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Modal } from '../ui/Modal';

export const LogisticsPanel: React.FC<{ trip: Trip }> = ({ trip }) => {
  const {
    members,
    currentUserId,
    setActiveNav,
    addLogisticsItem,
    updateLogisticsItem,
    deleteLogisticsItem,
    toggleChecklistItem,
    addChecklistItem,
    deleteChecklistItem,
    updateChecklistItemAssignee,
    showConfirm,
  } = useApp();

  const tripMembers = members.filter((m) => trip.memberIds.includes(m.id));

  // Checklist state
  const [newItemLabel, setNewItemLabel] = useState('');
  const [newItemGroup, setNewItemGroup] = useState<
    'Documents' | 'Packing' | 'Bookings'
  >('Packing');
  const [newItemAssignee, setNewItemAssignee] = useState(
    tripMembers.some((m) => m.id === currentUserId)
      ? currentUserId
      : tripMembers[0]?.id ?? currentUserId
  );

  // Logistics modal state
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<TravelLogistics | null>(
    null
  );
  const [type, setType] = useState<TravelLogistics['type']>('flight');
  const [direction, setDirection] =
    useState<TravelLogistics['direction']>('arrival');
  const [title, setTitle] = useState('');
  const [provider, setProvider] = useState('');
  const [code, setCode] = useState('');
  const [confirmationNumber, setConfirmationNumber] = useState('');
  const [startDateTime, setStartDateTime] = useState('');
  const [endDateTime, setEndDateTime] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [terminalOrPlatform, setTerminalOrPlatform] = useState('');
  const [status, setStatus] = useState<TravelLogistics['status']>('Confirmed');
  const [bookingError, setBookingError] = useState('');

  useEffect(() => {
    if (!bookingModalOpen) return;
    if (editingBooking) {
      setType(editingBooking.type);
      setDirection(editingBooking.direction);
      setTitle(editingBooking.title);
      setProvider(editingBooking.provider);
      setCode(editingBooking.code);
      setConfirmationNumber(editingBooking.confirmationNumber);
      setStartDateTime(editingBooking.startDateTime);
      setEndDateTime(editingBooking.endDateTime);
      setOrigin(editingBooking.origin ?? '');
      setDestination(editingBooking.destination ?? '');
      setTerminalOrPlatform(editingBooking.terminalOrPlatform ?? '');
      setStatus(editingBooking.status);
    } else {
      setType('flight');
      setDirection('arrival');
      setTitle('');
      setProvider('');
      setCode('');
      setConfirmationNumber('');
      setStartDateTime(`${trip.startDate}, 10:00`);
      setEndDateTime(`${trip.startDate}, 12:00`);
      setOrigin('');
      setDestination('');
      setTerminalOrPlatform('');
      setStatus('Confirmed');
    }
    setBookingError('');
  }, [bookingModalOpen, editingBooking, trip.startDate]);

  const handleSaveBooking = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setBookingError('Please enter a booking title.');
      return;
    }

    const payload: Omit<TravelLogistics, 'id'> = {
      type,
      direction,
      title: title.trim(),
      provider: provider.trim() || 'Direct Booking',
      code: code.trim() || 'Booking',
      confirmationNumber: confirmationNumber.trim() || 'PENDING',
      startDateTime: startDateTime.trim() || trip.startDate,
      endDateTime: endDateTime.trim() || trip.endDate,
      origin: origin.trim() || undefined,
      destination: destination.trim() || undefined,
      terminalOrPlatform: terminalOrPlatform.trim() || undefined,
      status,
    };

    if (editingBooking) {
      updateLogisticsItem(trip.id, editingBooking.id, payload);
    } else {
      addLogisticsItem(trip.id, payload);
    }
    setBookingModalOpen(false);
    setEditingBooking(null);
  };

  const handleAddChecklist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemLabel.trim()) return;
    addChecklistItem(
      trip.id,
      newItemLabel.trim(),
      newItemGroup,
      newItemAssignee
    );
    setNewItemLabel('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Arrival, Departure & Stay Confirmations */}
      <div className="lg:col-span-7 space-y-4 min-w-0">
        <div className="flex items-center justify-between gap-3 flex-wrap min-w-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#0F172A]">
              Arrival, Departure &amp; Reservations
            </h3>
            <p className="text-xs text-[#64748B]">
              Synced transport tickets, accommodation bookings, and other confirmations
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setActiveNav('stays')}
            >
              <BedDouble className="h-3.5 w-3.5 text-[#3B5BDB]" />
              Browse Stays
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setEditingBooking(null);
                setBookingModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Booking
            </Button>
          </div>
        </div>

        {trip.logistics.length === 0 ? (
          <Card className="p-6 text-center space-y-3">
            <p className="text-sm text-[#64748B]">
              No flight, rail, hotel, or other bookings attached to this trip yet.
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setEditingBooking(null);
                setBookingModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add First Booking
            </Button>
          </Card>
        ) : (
          <div className="space-y-3">
            {trip.logistics.map((item) => {
              const Icon =
                item.direction === 'arrival'
                  ? PlaneLanding
                  : item.direction === 'departure'
                  ? PlaneTakeoff
                  : item.type === 'train'
                  ? Train
                  : item.type === 'ferry'
                  ? Ship
                  : item.type === 'rental'
                  ? Car
                  : item.type === 'other'
                  ? Package
                  : BedDouble;

              return (
                <Card key={item.id} className="p-4 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 min-w-0">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="h-10 w-10 rounded-xl bg-[#EDF2FF] text-[#3B5BDB] flex items-center justify-center shrink-0">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-bold text-[#0F172A] break-words">
                            {item.title}
                          </h4>
                          <Badge
                            variant={
                              item.status === 'Confirmed' ? 'emerald' : 'amber'
                            }
                          >
                            {item.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-[#64748B] mt-0.5 break-words">
                          {item.provider} · {item.code}
                          {item.terminalOrPlatform
                            ? ` · ${item.terminalOrPlatform}`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap shrink-0">
                      <span className="font-mono text-xs font-semibold bg-[#F1F5F9] text-[#0F172A] px-2.5 py-1 rounded-lg mr-1 break-all">
                        {item.confirmationNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBooking(item);
                          setBookingModalOpen(true);
                        }}
                        aria-label={`Edit ${item.title}`}
                        className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          showConfirm({
                            title: 'Delete booking?',
                            description: `Remove "${item.title}" (${item.confirmationNumber}) from ${trip.title}?`,
                            confirmLabel: 'Delete',
                            variant: 'danger',
                            onConfirm: () =>
                              deleteLogisticsItem(trip.id, item.id),
                          })
                        }
                        aria-label={`Delete ${item.title}`}
                        className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#FFF1F2] hover:text-[#E11D48] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-[#F1F5F9] grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-[#64748B]">
                        Departure / Check-in:{' '}
                      </span>
                      <span className="font-semibold text-[#0F172A] tabular-nums">
                        {item.startDateTime}
                      </span>
                      {item.origin && (
                        <span className="text-[#64748B]"> · {item.origin}</span>
                      )}
                    </div>
                    <div>
                      <span className="text-[#64748B]">
                        Arrival / Check-out:{' '}
                      </span>
                      <span className="font-semibold text-[#0F172A] tabular-nums">
                        {item.endDateTime}
                      </span>
                      {item.destination && (
                        <span className="text-[#64748B]">
                          {' '}
                          · {item.destination}
                        </span>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Shared Checklist */}
      <div className="lg:col-span-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-[#0F172A]">
            Shared Travel Checklist
          </h3>
          <p className="text-xs text-[#64748B]">
            {trip.checklist.filter((c) => c.completed).length} of{' '}
            {trip.checklist.length} tasks ready
          </p>
        </div>

        <Card className="p-4 space-y-4">
          <form onSubmit={handleAddChecklist} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={newItemLabel}
                onChange={(e) => setNewItemLabel(e.target.value)}
                placeholder="Add packing or booking task…"
                aria-label="New checklist task"
                className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
              <Button type="submit" size="sm" variant="primary" aria-label="Add checklist item">
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Task group"
                value={newItemGroup}
                onChange={(e) =>
                  setNewItemGroup(
                    e.target.value as 'Documents' | 'Packing' | 'Bookings'
                  )
                }
                className="h-8 px-2 rounded-lg border border-[#E2E8F0] text-xs bg-white"
              >
                <option value="Packing">Packing</option>
                <option value="Bookings">Bookings</option>
                <option value="Documents">Documents</option>
              </select>

              <select
                aria-label="Assign task to member"
                value={newItemAssignee}
                onChange={(e) => setNewItemAssignee(e.target.value)}
                className="h-8 px-2 rounded-lg border border-[#E2E8F0] text-xs bg-white"
              >
                {tripMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    Assign: {m.shortName}
                  </option>
                ))}
              </select>
            </div>
          </form>

          <div className="divide-y divide-[#F1F5F9]">
            {trip.checklist.map((item) => {
              const assignee = item.assignedTo
                ? getMemberById(members, item.assignedTo)
                : undefined;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-2.5 hover:bg-[#F8FAFC] px-1 rounded-lg transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => toggleChecklistItem(trip.id, item.id)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    {item.completed ? (
                      <CheckSquare className="h-4 w-4 text-[#059669] shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-[#94A3B8] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-medium truncate ${
                          item.completed
                            ? 'line-through text-[#94A3B8]'
                            : 'text-[#0F172A]'
                        }`}
                      >
                        {item.label}
                      </p>
                      <span className="text-[10px] text-[#64748B]">
                        {item.group}
                      </span>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {assignee && <Avatar member={assignee} size="xs" />}
                    <select
                      aria-label={`Reassign ${item.label}`}
                      value={item.assignedTo ?? ''}
                      onChange={(e) =>
                        updateChecklistItemAssignee(
                          trip.id,
                          item.id,
                          e.target.value || undefined
                        )
                      }
                      className="h-7 max-w-[92px] rounded-md border border-[#E2E8F0] bg-white px-1.5 text-[11px] text-[#475569] cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#3B5BDB]"
                    >
                      <option value="">Unassigned</option>
                      {tripMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.shortName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => deleteChecklistItem(trip.id, item.id)}
                      aria-label={`Delete ${item.label}`}
                      className="p-1 rounded-md text-[#64748B] hover:bg-[#FFF1F2] hover:text-[#E11D48] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Add/Edit Booking Modal */}
      <Modal
        open={bookingModalOpen}
        onClose={() => {
          setBookingModalOpen(false);
          setEditingBooking(null);
        }}
        title={editingBooking ? 'Edit Booking' : 'Add Travel Booking'}
        subtitle={`Manage transport, accommodation, or other reservations for ${trip.title}`}
        maxWidth="lg"
      >
        <form onSubmit={handleSaveBooking} className="space-y-4">
          {bookingError && (
            <p role="alert" className="text-xs font-medium text-[#E11D48]">
              {bookingError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="bk-type"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Booking Type
              </label>
              <select
                id="bk-type"
                value={type}
                onChange={(e) =>
                  setType(e.target.value as TravelLogistics['type'])
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white"
              >
                <option value="flight">Flight (Transport)</option>
                <option value="train">Train (Transport)</option>
                <option value="ferry">Ferry (Transport)</option>
                <option value="rental">Car Rental (Transport)</option>
                <option value="hotel">Hotel / Villa (Stay)</option>
                <option value="other">Other Booking</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="bk-dir"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Category / Leg
              </label>
              <select
                id="bk-dir"
                value={direction}
                onChange={(e) =>
                  setDirection(e.target.value as TravelLogistics['direction'])
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white"
              >
                <option value="arrival">Arrival</option>
                <option value="departure">Departure</option>
                <option value="transfer">Transfer</option>
                <option value="stay">Stay</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="bk-status"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Status
              </label>
              <select
                id="bk-status"
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as TravelLogistics['status'])
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white"
              >
                <option value="Confirmed">Confirmed</option>
                <option value="Pending">Pending</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="bk-title"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Booking Title *
            </label>
            <input
              id="bk-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setBookingError('');
              }}
              placeholder="e.g. Eurostar London → Paris or Hotel Le Marais"
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="bk-provider"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Provider
              </label>
              <input
                id="bk-provider"
                type="text"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="e.g. Trenitalia, Airbnb"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="bk-code"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Route / Check-in Code
              </label>
              <input
                id="bk-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. AZ 609 or Check-in 15:00"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="bk-conf"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Confirmation #
              </label>
              <input
                id="bk-conf"
                type="text"
                value={confirmationNumber}
                onChange={(e) => setConfirmationNumber(e.target.value)}
                placeholder="e.g. PNR-9921"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="bk-start"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Departure / Check-in Time
              </label>
              <input
                id="bk-start"
                type="text"
                value={startDateTime}
                onChange={(e) => setStartDateTime(e.target.value)}
                placeholder="e.g. Dec 6, 09:00"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="bk-end"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Arrival / Check-out Time
              </label>
              <input
                id="bk-end"
                type="text"
                value={endDateTime}
                onChange={(e) => setEndDateTime(e.target.value)}
                placeholder="e.g. Dec 6, 12:15"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="bk-origin"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Origin (optional)
              </label>
              <input
                id="bk-origin"
                type="text"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="e.g. Roma Termini"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="bk-dest"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Destination / Address
              </label>
              <input
                id="bk-dest"
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="e.g. Napoli Centrale"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="bk-term"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Terminal / Platform / Room
              </label>
              <input
                id="bk-term"
                type="text"
                value={terminalOrPlatform}
                onChange={(e) => setTerminalOrPlatform(e.target.value)}
                placeholder="e.g. Terminal 3"
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0]">
            <Button
              variant="secondary"
              onClick={() => {
                setBookingModalOpen(false);
                setEditingBooking(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editingBooking ? 'Save Booking' : 'Add Booking'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
