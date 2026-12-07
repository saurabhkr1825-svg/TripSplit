import React, { useEffect, useState } from 'react';
import { Sparkles, UserPlus } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { CurrencyCode, Trip, TripStatus } from '../../types';
import {
  CURRENCY_META,
  convertCurrency,
  getCurrencyDecimals,
  getCurrencySymbol,
} from '../../utils/currency';
import { generateTripDays, isEndDateBeforeStartDate } from '../../utils/dates';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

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

  useEffect(() => {
    if (!createTripModalOpen) return;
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
  }, [createTripModalOpen, editingTrip, members, preferredCurrency, isCloudMode]);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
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
      updateTrip(editingTrip.id, {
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
      });
      closeTripModal();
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
      stops: [],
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

    addTrip(newTrip, { openInviteModal: inviteAfterCreate });
    closeTripModal();
  };

  return (
    <Modal
      open={createTripModalOpen}
      onClose={closeTripModal}
      title={isEditing ? 'Edit Trip Details' : 'Plan a New Trip'}
      subtitle={
        isEditing
          ? 'Update destination, travel dates, budget, currency, or companions.'
          : 'Create a shared workspace for routes, bookings, and split expenses.'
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

        {error && (
          <p role="alert" className="text-xs font-medium text-[#E11D48]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0]">
          <Button variant="secondary" onClick={closeTripModal}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            {isEditing ? 'Save Trip Changes' : 'Create Trip'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
