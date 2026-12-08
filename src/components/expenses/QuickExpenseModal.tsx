import React, { useEffect, useRef, useState } from 'react';
import { Check, Compass } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  CurrencyCode,
  ExpenseCategory,
  SplitType,
} from '../../types';
import {
  CURRENCY_META,
  convertWithRate,
  formatCurrency,
  getExchangeRate,
  toMinorUnits,
} from '../../utils/currency';
import {
  allocateMinorUnits,
  computeSplits,
  getEligibleParticipantIds,
  isMemberEligibleForExpense,
} from '../../utils/settlements';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

const CATEGORIES: ExpenseCategory[] = [
  'Food & Dining',
  'Accommodation',
  'Transport',
  'Activities',
  'Groceries',
  'Other',
];

export const QuickExpenseModal: React.FC = () => {
  const {
    quickExpenseModal,
    closeQuickExpense,
    trips,
    members,
    currentUserId,
    addOrUpdateExpense,
    isCloudMode,
    setCreateTripModalOpen,
  } = useApp();

  const editing = quickExpenseModal.editingExpense;

  const [tripId, setTripId] = useState(
    editing?.tripId ?? quickExpenseModal.defaultTripId ?? trips[0]?.id ?? ''
  );
  const [title, setTitle] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [exchangeRateStr, setExchangeRateStr] = useState('1');
  const [date, setDate] = useState('2026-12-07');
  const [category, setCategory] = useState<ExpenseCategory>('Food & Dining');
  const [paidById, setPaidById] = useState(currentUserId);
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [isFixedCost, setIsFixedCost] = useState<boolean>(false);
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [customValues, setCustomValues] = useState<Record<string, number>>({});
  const [linkedStopId, setLinkedStopId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Sync defaults when modal opens
  useEffect(() => {
    if (!quickExpenseModal.open) return;

    const activeTripId =
      editing?.tripId ?? quickExpenseModal.defaultTripId ?? trips[0]?.id ?? '';
    const trip = trips.find((t) => t.id === activeTripId) ?? trips[0];
    const tripMembers = trip?.memberIds ?? members.map((m) => m.id);

    setTripId(activeTripId);
    if (editing) {
      setTitle(editing.title);
      setAmountStr(String(editing.amount));
      setCurrency(editing.currency);
      const baseCurr = trip?.baseCurrency ?? editing.baseCurrency ?? 'USD';
      const snapRate =
        editing.exchangeRateToBase && editing.exchangeRateToBase > 0
          ? editing.exchangeRateToBase
          : getExchangeRate(editing.currency, baseCurr);
      setExchangeRateStr(String(Number(snapRate.toFixed(6))));
      setDate(editing.date);
      setCategory(editing.category);
      setPaidById(editing.paidById);
      setSplitType(editing.splitType);
      setIsFixedCost(Boolean(editing.isFixedCost));
      setParticipantIds(editing.splits.map((s) => s.memberId));
      const cv: Record<string, number> = {};
      editing.splits.forEach((s) => {
        cv[s.memberId] = s.rawValue ?? s.amount;
      });
      setCustomValues(cv);
      setLinkedStopId(editing.linkedStopId ?? '');
      setNotes(editing.notes ?? '');
    } else {
      const defaultDate = trip?.startDate ?? '2026-12-07';
      const eligibleIds = trip
        ? getEligibleParticipantIds(trip, defaultDate)
        : tripMembers;
      const defaultParticipants =
        eligibleIds.length > 0 ? eligibleIds : tripMembers;

      setTitle('');
      setAmountStr('');
      const baseCurr = trip?.baseCurrency ?? 'USD';
      setCurrency(baseCurr);
      setExchangeRateStr('1');
      setDate(defaultDate);
      setCategory('Food & Dining');
      setPaidById(
        defaultParticipants.includes(currentUserId)
          ? currentUserId
          : defaultParticipants[0] ?? tripMembers[0]
      );
      setSplitType('equal');
      setIsFixedCost(false);
      setParticipantIds(defaultParticipants);
      const tenths = allocateMinorUnits(
        1000,
        defaultParticipants.map(() => 1)
      );
      const cv: Record<string, number> = {};
      defaultParticipants.forEach((id, idx) => {
        cv[id] = tenths[idx] / 10;
      });
      setCustomValues(cv);
      setLinkedStopId(quickExpenseModal.defaultStopId ?? '');
      setNotes('');
    }
    setError('');
    setSubmitting(false);
    submittingRef.current = false;
  }, [quickExpenseModal, editing, trips, members, currentUserId]);

  const activeTrip = trips.find((t) => t.id === tripId) ?? trips[0];
  const baseCurrency = activeTrip?.baseCurrency ?? 'USD';
  const tripMembers = members.filter((m) =>
    activeTrip?.memberIds.includes(m.id)
  );
  const amountNum = parseFloat(amountStr) || 0;
  const decimals = CURRENCY_META[currency].decimals;
  const exchangeRateNum =
    currency === baseCurrency
      ? 1
      : parseFloat(exchangeRateStr) || getExchangeRate(currency, baseCurrency);

  const handleTripChange = (newTripId: string) => {
    setTripId(newTripId);
    const nextTrip = trips.find((t) => t.id === newTripId);
    if (nextTrip) {
      setCurrency(nextTrip.baseCurrency);
      setExchangeRateStr('1');
      const eligibleIds = getEligibleParticipantIds(nextTrip, date, isFixedCost);
      const nextParticipants =
        eligibleIds.length > 0 ? eligibleIds : nextTrip.memberIds;
      setParticipantIds(nextParticipants);
      if (!nextTrip.memberIds.includes(paidById)) {
        setPaidById(nextParticipants[0] ?? nextTrip.memberIds[0]);
      }
      setLinkedStopId('');
    }
  };

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (!editing && activeTrip && !isFixedCost) {
      const eligibleIds = getEligibleParticipantIds(activeTrip, nextDate, false);
      if (eligibleIds.length > 0) {
        setParticipantIds(eligibleIds);
      }
    }
  };

  const handleFixedCostToggle = (nextFixed: boolean) => {
    setIsFixedCost(nextFixed);
    if (!activeTrip) return;
    if (nextFixed) {
      const activeFixedIds = getEligibleParticipantIds(activeTrip, date, true);
      if (activeFixedIds.length > 0) {
        setParticipantIds(activeFixedIds);
      }
    } else if (!editing) {
      const dateEligible = getEligibleParticipantIds(activeTrip, date, false);
      if (dateEligible.length > 0) {
        setParticipantIds(dateEligible);
      }
    }
  };

  const handleCurrencyChange = (nextCurrency: CurrencyCode) => {
    setCurrency(nextCurrency);
    const rate = getExchangeRate(nextCurrency, baseCurrency);
    setExchangeRateStr(String(Number(rate.toFixed(6))));
  };

  const toggleParticipant = (id: string) => {
    setParticipantIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSplitTypeChange = (nextType: SplitType) => {
    setSplitType(nextType);
    const cv: Record<string, number> = {};
    if (nextType === 'exact') {
      const equalExact = computeSplits(
        amountNum,
        participantIds,
        'equal',
        {},
        decimals
      );
      equalExact.forEach((s) => {
        cv[s.memberId] = s.amount;
      });
    } else if (nextType === 'percentage') {
      const tenths = allocateMinorUnits(
        1000,
        participantIds.map(() => 1)
      );
      participantIds.forEach((id, idx) => {
        cv[id] = tenths[idx] / 10;
      });
    } else if (nextType === 'shares') {
      participantIds.forEach((id) => (cv[id] = 1));
    }
    setCustomValues(cv);
  };

  const computedSplits = computeSplits(
    amountNum,
    participantIds,
    splitType,
    customValues,
    decimals
  );

  const splitSum = computedSplits.reduce((acc, s) => acc + s.amount, 0);
  const splitSumMinor = toMinorUnits(splitSum, currency);
  const amountMinor = toMinorUnits(amountNum, currency);
  const pctSum =
    splitType === 'percentage'
      ? participantIds.reduce((acc, id) => acc + (customValues[id] ?? 0), 0)
      : 100;

  const isSplitValid =
    amountMinor > 0 &&
    participantIds.length > 0 &&
    (splitType === 'equal' ||
      (splitType === 'shares' &&
        participantIds.some((id) => (customValues[id] ?? 1) > 0)) ||
      (splitType === 'exact' && splitSumMinor === amountMinor) ||
      (splitType === 'percentage' && Math.abs(pctSum - 100) <= 0.5));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    if (!activeTrip) {
      setError('Create or join a trip before adding an expense.');
      return;
    }
    if (!title.trim()) {
      setError('Enter an expense description.');
      return;
    }
    if (amountMinor <= 0) {
      setError('Enter an amount greater than 0.');
      return;
    }
    if (currency !== baseCurrency && exchangeRateNum <= 0) {
      setError('Enter a valid exchange rate greater than 0.');
      return;
    }
    if (participantIds.length === 0) {
      setError('Select at least one traveler to split with.');
      return;
    }
    if (!isSplitValid) {
      setError(
        splitType === 'exact'
          ? `Exact amounts must sum to ${formatCurrency(amountNum, currency)}.`
          : splitType === 'shares'
          ? 'At least one traveler must have more than 0 shares.'
          : 'Percentages must sum to 100%.'
      );
      return;
    }

    const amountInBase =
      currency === baseCurrency
        ? amountNum
        : convertWithRate(amountNum, exchangeRateNum, baseCurrency);

    const payload = {
      tripId,
      title: title.trim(),
      amount: amountNum,
      currency,
      baseCurrency,
      exchangeRateToBase: exchangeRateNum,
      amountInBase,
      date,
      category,
      paidById,
      splitType,
      splits: computedSplits,
      isFixedCost,
      linkedStopId: linkedStopId || undefined,
      notes: notes.trim() || undefined,
    };

    if (!isCloudMode) {
      void addOrUpdateExpense(payload, editing?.id);
      closeQuickExpense();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const ok = await addOrUpdateExpense(payload, editing?.id);
      if (ok) {
        closeQuickExpense();
      } else {
        setError('Unable to save expense. Check your permissions and try again.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (quickExpenseModal.open && trips.length === 0) {
    return (
      <Modal
        open={quickExpenseModal.open}
        onClose={closeQuickExpense}
        title="Add Group Expense"
        subtitle="Create or join a trip first to log shared expenses."
        maxWidth="sm"
      >
        <div className="text-center py-6 space-y-4">
          <div className="h-12 w-12 rounded-xl bg-[#EDF2FF] text-[#3B5BDB] flex items-center justify-center mx-auto">
            <Compass className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-[#0F172A]">
              No trip workspace selected
            </p>
            <p className="text-xs text-[#64748B] max-w-xs mx-auto leading-relaxed">
              Every shared expense belongs to a trip. Create a trip first so TripSplit can track balances and split settlements.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-2">
            <Button variant="secondary" onClick={closeQuickExpense}>
              Close
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                closeQuickExpense();
                setCreateTripModalOpen(true);
              }}
            >
              Create New Trip
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={quickExpenseModal.open}
      onClose={closeQuickExpense}
      title={editing ? 'Edit Expense' : 'Add Group Expense'}
      subtitle="Log what was paid and split equally or with custom shares."
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-[#FFF1F2] border border-[#FFE4E6] px-3.5 py-2.5 text-xs font-medium text-[#E11D48]"
          >
            {error}
          </div>
        )}

        {/* Top Row: Trip & Category */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="exp-trip"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Trip
            </label>
            <select
              id="exp-trip"
              value={tripId}
              onChange={(e) => handleTripChange(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.baseCurrency})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="exp-cat"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Category
            </label>
            <select
              id="exp-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Description + Amount & Currency */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-6">
            <label
              htmlFor="exp-title"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Description *
            </label>
            <input
              id="exp-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setError('');
              }}
              placeholder="e.g. Ferry tickets, Dinner, Taxi"
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div className="sm:col-span-4">
            <label
              htmlFor="exp-amount"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Amount *
            </label>
            <input
              id="exp-amount"
              type="number"
              step="any"
              min="0"
              value={amountStr}
              onChange={(e) => {
                setAmountStr(e.target.value);
                setError('');
              }}
              placeholder="0.00"
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="exp-curr"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Currency
            </label>
            <select
              id="exp-curr"
              value={currency}
              onChange={(e) => handleCurrencyChange(e.target.value as CurrencyCode)}
              className="w-full h-10 px-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              {Object.keys(CURRENCY_META).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* FX Rate Snapshot when expense currency differs from trip base currency */}
        {currency !== baseCurrency && (
          <div className="rounded-xl border border-[#DBE4FF] bg-[#F8FAFF] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="text-xs text-[#334155]">
              <span className="font-semibold text-[#0F172A]">
                Exchange Rate Snapshot
              </span>{' '}
              <span className="text-[#64748B]">
                (1 {currency} → {baseCurrency})
              </span>
              {amountNum > 0 && (
                <span className="block text-[11px] font-semibold text-[#3B5BDB] mt-0.5 tabular-nums">
                  Converted:{' '}
                  {formatCurrency(
                    convertWithRate(amountNum, exchangeRateNum, baseCurrency),
                    baseCurrency
                  )}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <label
                htmlFor="exp-fx-rate"
                className="text-[11px] font-medium text-[#64748B]"
              >
                Rate
              </label>
              <input
                id="exp-fx-rate"
                type="number"
                step="any"
                min="0.000001"
                value={exchangeRateStr}
                onChange={(e) => setExchangeRateStr(e.target.value)}
                className="w-28 h-8 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
            </div>
          </div>
        )}

        {/* Date & Optional Stop Link */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="exp-date"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Date
            </label>
            <input
              id="exp-date"
              type="date"
              value={date}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div>
            <label
              htmlFor="exp-stop"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Link to Itinerary Stop (optional)
            </label>
            <select
              id="exp-stop"
              value={linkedStopId}
              onChange={(e) => setLinkedStopId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              <option value="">No linked stop</option>
              {activeTrip?.stops.map((s) => (
                <option key={s.id} value={s.id}>
                  Day {s.dayIndex + 1} · {s.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Payer Selection */}
        <div>
          <span className="block text-xs font-semibold text-[#334155] mb-2">
            Paid by
          </span>
          <div className="flex flex-wrap gap-2">
            {tripMembers.map((m) => {
              const selected = paidById === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaidById(m.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#3B5BDB] bg-[#EDF2FF] text-[#3B5BDB] font-semibold'
                      : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Avatar member={m} size="xs" />
                  {m.shortName}
                </button>
              );
            })}
          </div>
        </div>

        {/* Fixed Trip Cost Toggle */}
        <label className="flex items-start justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 cursor-pointer hover:border-[#CBD5E1] transition-colors">
          <div className="space-y-0.5">
            <span className="block text-xs font-bold text-[#0F172A]">
              Fixed Trip Cost
            </span>
            <span className="block text-[11px] text-[#64748B]">
              Allocate to all explicitly selected members (offers all active travelers and ignores late-join/early-departure date filters).
            </span>
          </div>
          <input
            type="checkbox"
            aria-label="Fixed Trip Cost"
            checked={isFixedCost}
            onChange={(e) => handleFixedCostToggle(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#3B5BDB] focus:ring-[#3B5BDB] shrink-0"
          />
        </label>

        {/* Split Mode & Participants */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-[#0F172A]">
              Split between ({participantIds.length} travelers)
            </span>
            <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5">
              {(
                [
                  { id: 'equal', label: 'Equal' },
                  { id: 'exact', label: 'Exact' },
                  { id: 'percentage', label: '%' },
                  { id: 'shares', label: 'Shares' },
                ] as { id: SplitType; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSplitTypeChange(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    splitType === tab.id
                      ? 'bg-[#3B5BDB] text-white'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {tripMembers.map((m) => {
              const included = participantIds.includes(m.id);
              const splitRow = computedSplits.find((s) => s.memberId === m.id);
              const shareAmount = splitRow?.amount ?? 0;
              const membership = activeTrip?.tripMembers?.find(
                (tm) => tm.memberId === m.id
              );
              const eligible =
                isFixedCost ||
                !membership ||
                isMemberEligibleForExpense(membership, date);
              const eligibilityTag = isFixedCost
                ? membership?.leftAt && date.slice(0, 10) > membership.leftAt.slice(0, 10)
                  ? 'Fixed (Departed)'
                  : membership?.joinedAt &&
                      date.slice(0, 10) < membership.joinedAt.slice(0, 10)
                    ? 'Fixed (Late joiner)'
                    : null
                : !eligible
                ? membership?.leftAt && date.slice(0, 10) > membership.leftAt.slice(0, 10)
                  ? 'Departed'
                  : membership?.joinedAt &&
                      date.slice(0, 10) < membership.joinedAt.slice(0, 10)
                    ? 'Joined later'
                    : 'Inactive'
                : null;

              return (
                <div
                  key={m.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 bg-white transition-colors ${
                    included ? 'border-[#CBD5E1]' : 'border-[#E2E8F0] opacity-60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleParticipant(m.id)}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <span
                      className={`h-4 w-4 rounded flex items-center justify-center border shrink-0 ${
                        included
                          ? 'bg-[#3B5BDB] border-[#3B5BDB] text-white'
                          : 'border-[#CBD5E1] bg-white'
                      }`}
                    >
                      {included && <Check className="h-3 w-3" />}
                    </span>
                    <Avatar member={m} size="xs" />
                    <span className="text-xs font-semibold text-[#0F172A] truncate">
                      {m.name}
                    </span>
                    {eligibilityTag && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#B45309] shrink-0">
                        {eligibilityTag}
                      </span>
                    )}
                  </button>

                  {included && (
                    <div className="flex items-center gap-2 shrink-0">
                      {splitType !== 'equal' && (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            aria-label={`${m.name} split value`}
                            value={customValues[m.id] ?? ''}
                            onChange={(e) =>
                              setCustomValues((prev) => ({
                                ...prev,
                                [m.id]: parseFloat(e.target.value) || 0,
                              }))
                            }
                            className="w-20 h-7 px-2 rounded-lg border border-[#E2E8F0] text-xs text-right tabular-nums focus:outline-none focus:ring-1 focus:ring-[#3B5BDB]"
                          />
                          <span className="text-[11px] text-[#64748B] w-4">
                            {splitType === 'percentage'
                              ? '%'
                              : splitType === 'shares'
                              ? '×'
                              : CURRENCY_META[currency].symbol}
                          </span>
                        </div>
                      )}
                      <span className="text-xs font-bold text-[#0F172A] tabular-nums min-w-[64px] text-right">
                        {formatCurrency(shareAmount, currency)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {amountNum > 0 && splitType === 'exact' && (
            <div className="flex justify-between text-xs pt-1">
              <span className="text-[#64748B]">Allocated total</span>
              <span
                className={`font-semibold tabular-nums ${
                  splitSumMinor === amountMinor
                    ? 'text-[#059669]'
                    : 'text-[#E11D48]'
                }`}
              >
                {formatCurrency(splitSum, currency)} /{' '}
                {formatCurrency(amountNum, currency)}
              </span>
            </div>
          )}

          {splitType === 'percentage' && (
            <div className="flex justify-between text-xs pt-1">
              <span className="text-[#64748B]">Total percentage</span>
              <span
                className={`font-semibold tabular-nums ${
                  Math.abs(pctSum - 100) <= 0.5
                    ? 'text-[#059669]'
                    : 'text-[#E11D48]'
                }`}
              >
                {pctSum.toFixed(1)}% / 100%
              </span>
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="exp-notes"
            className="block text-xs font-semibold text-[#334155] mb-1.5"
          >
            Notes (optional)
          </label>
          <input
            id="exp-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Receipt note, tip details, or booking reference"
            className="w-full h-9 px-3 rounded-xl border border-[#E2E8F0] text-xs focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0]">
          <Button
            variant="secondary"
            onClick={closeQuickExpense}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button type="submit" variant="coral" disabled={submitting}>
            {submitting
              ? editing
                ? 'Saving...'
                : 'Adding...'
              : editing
              ? 'Save Changes'
              : 'Save Expense'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
