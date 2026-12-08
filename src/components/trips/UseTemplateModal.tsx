import React, { useEffect, useRef, useState } from 'react';
import { Calendar, CopyPlus, ShieldCheck, UserPlus } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { CurrencyCode, TripTemplate } from '../../types';
import { CURRENCY_META, convertCurrency, formatCurrency } from '../../utils/currency';
import { addDaysToIsoDate, isEndDateBeforeStartDate } from '../../utils/dates';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface UseTemplateModalProps {
  open: boolean;
  onClose: () => void;
  template: TripTemplate | null;
}

export const UseTemplateModal: React.FC<UseTemplateModalProps> = ({
  open,
  onClose,
  template,
}) => {
  const {
    members,
    currentUserId,
    preferredCurrency,
    isDemoMode,
    createTripFromCustomTemplate,
  } = useApp();

  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState('2027-03-10');
  const [endDate, setEndDate] = useState('2027-03-13');
  const [baseCurrency, setBaseCurrency] =
    useState<CurrencyCode>(preferredCurrency);
  const [budgetStr, setBudgetStr] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [inviteAfterCreate, setInviteAfterCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !template) return;
    const defaultStart = new Date(Date.now() + 7 * 86400000)
      .toISOString()
      .slice(0, 10);
    const defaultEnd = addDaysToIsoDate(
      defaultStart,
      Math.max(0, template.durationDays - 1)
    );
    const targetCurrency = template.baseCurrency || preferredCurrency;

    setTitle(template.name.replace(/\s+Template$/i, ''));
    setDestination(template.destination);
    setStartDate(defaultStart);
    setEndDate(defaultEnd);
    setBaseCurrency(targetCurrency);
    setBudgetStr(
      template.estimatedBudget && template.estimatedBudget > 0
        ? String(template.estimatedBudget)
        : ''
    );
    setSelectedMemberIds(
      isDemoMode ? members.map((m) => m.id) : currentUserId ? [currentUserId] : []
    );
    setInviteAfterCreate(!isDemoMode);
    setSubmitting(false);
    submittingRef.current = false;
    setError('');
  }, [open, template, preferredCurrency, isDemoMode, members, currentUserId]);

  if (!template) return null;

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    setError('');
    if (nextStart) {
      setEndDate(
        addDaysToIsoDate(nextStart, Math.max(0, template.durationDays - 1))
      );
    }
  };

  const handleCurrencyChange = (nextCurr: CurrencyCode) => {
    const parsed = parseFloat(budgetStr);
    if (Number.isFinite(parsed) && parsed > 0 && nextCurr !== baseCurrency) {
      setBudgetStr(String(convertCurrency(parsed, baseCurrency, nextCurr)));
    }
    setBaseCurrency(nextCurr);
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
      setError('New trip name is required.');
      return;
    }
    if (!startDate || !endDate || isEndDateBeforeStartDate(startDate, endDate)) {
      setError('End date cannot be earlier than start date.');
      return;
    }

    const parsedBudget =
      budgetStr.trim() === '' ? null : Math.max(0, Number(budgetStr) || 0);

    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      await createTripFromCustomTemplate(
        template,
        {
          title: title.trim(),
          destination: destination.trim() || template.destination,
          startDate,
          endDate,
          baseCurrency,
          budget: parsedBudget,
          memberIds: isDemoMode
            ? selectedMemberIds
            : currentUserId
            ? [currentUserId]
            : [],
        },
        { openInviteModal: inviteAfterCreate }
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to create trip from template.'
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Trip from Template"
      subtitle={`Start a fresh collaborative workspace from "${template.name}" (${template.stops.length} stops · ${template.durationDays} days).`}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] px-3 py-2 text-[11px] text-[#065F46] flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#059669]" />
          <span>
            Generates brand-new trip and stop IDs, recalculates day dates from your start date, and preserves route coordinates and transport modes—without copying past expenses, balances, or members.
          </span>
        </div>

        <div>
          <label
            htmlFor="use-tpl-title"
            className="block text-xs font-semibold text-[#334155] mb-1.5"
          >
            New Trip Name *
          </label>
          <input
            id="use-tpl-title"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError('');
            }}
            placeholder="e.g. Rajasthan Winter 2027"
            className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>

        <div>
          <label
            htmlFor="use-tpl-destination"
            className="block text-xs font-semibold text-[#334155] mb-1.5"
          >
            Destination
          </label>
          <input
            id="use-tpl-destination"
            type="text"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="e.g. Rajasthan, India"
            className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="use-tpl-start"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Start Date *
            </label>
            <input
              id="use-tpl-start"
              type="date"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
          <div>
            <label
              htmlFor="use-tpl-end"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              End Date *
            </label>
            <input
              id="use-tpl-end"
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setError('');
              }}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="use-tpl-currency"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Base Currency
            </label>
            <select
              id="use-tpl-currency"
              value={baseCurrency}
              onChange={(e) => handleCurrencyChange(e.target.value as CurrencyCode)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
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
              htmlFor="use-tpl-budget"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Trip Budget ({CURRENCY_META[baseCurrency].symbol})
            </label>
            <input
              id="use-tpl-budget"
              type="number"
              min="0"
              step="1"
              value={budgetStr}
              onChange={(e) => setBudgetStr(e.target.value)}
              placeholder={
                template.estimatedBudget
                  ? formatCurrency(template.estimatedBudget, template.baseCurrency)
                  : 'Optional'
              }
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            />
          </div>
        </div>

        {isDemoMode ? (
          <div>
            <span className="block text-xs font-semibold text-[#334155] mb-2">
              Initial Trip Members
            </span>
            <div className="flex flex-wrap gap-2">
              {members.map((m) => {
                const active = selectedMemberIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMember(m.id)}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#EDF2FF] border-[#3B5BDB] text-[#3B5BDB]'
                        : 'bg-white border-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    <Avatar member={m} size="xs" />
                    {m.shortName}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <label className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={inviteAfterCreate}
              onChange={(e) => setInviteAfterCreate(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#3B5BDB]"
            />
            <span className="text-xs text-[#334155]">
              <strong className="inline-flex items-center gap-1 text-[#0F172A]">
                <UserPlus className="h-3.5 w-3.5 text-[#3B5BDB]" />
                Invite friends immediately after creation
              </strong>
              <span className="block text-[11px] text-[#64748B] mt-0.5">
                You will be created as the trip administrator and can share a `/join` link with co-travelers.
              </span>
            </span>
          </label>
        )}

        <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 text-[11px] text-[#475569] flex items-center gap-2">
          <Calendar className="h-3.5 w-3.5 text-[#3B5BDB] shrink-0" />
          <span>
            Copying <strong>{template.stops.length} stops</strong> across{' '}
            <strong>{template.durationDays} days</strong>
            {template.reusableLogistics.length > 0
              ? ` and ${template.reusableLogistics.length} reusable booking outline(s)`
              : ''}
            .
          </span>
        </div>

        {error && (
          <p
            role="alert"
            className="text-xs font-medium text-[#E11D48] bg-[#FFF1F2] border border-[#FFE4E6] rounded-xl px-3 py-2"
          >
            {error}
          </p>
        )}

        <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            <CopyPlus className="h-4 w-4" />
            {submitting ? 'Creating Trip…' : 'Create Trip from Template'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
