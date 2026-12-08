import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { CurrencyCode, Settlement, SettlementStatus } from '../../types';
import {
  formatCurrency,
  getCurrencyDecimals,
  toMinorUnits,
} from '../../utils/currency';
import { getMemberById } from '../../utils/settlements';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface SettlementModalProps {
  open: boolean;
  onClose: () => void;
  tripId: string;
  currency: CurrencyCode;
  fromMemberId: string;
  toMemberId: string;
  suggestedAmount: number;
}

const METHODS: Settlement['method'][] = [
  'Wise',
  'Venmo',
  'Bank Transfer',
  'Cash',
  'Card',
];

export const SettlementModal: React.FC<SettlementModalProps> = ({
  open,
  onClose,
  tripId,
  currency,
  fromMemberId,
  toMemberId,
  suggestedAmount,
}) => {
  const { members, addSettlement, isCloudMode } = useApp();
  const [amountStr, setAmountStr] = useState(String(suggestedAmount));
  const [method, setMethod] = useState<Settlement['method']>('Wise');
  const [status, setStatus] = useState<SettlementStatus>('confirmed');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (open) {
      setAmountStr(String(suggestedAmount));
      setMethod('Wise');
      setStatus('confirmed');
      setNote('');
      setError('');
      setSubmitting(false);
      submittingRef.current = false;
    }
  }, [open, suggestedAmount]);

  const fromMember = getMemberById(members, fromMemberId);
  const toMember = getMemberById(members, toMemberId);
  const amount = parseFloat(amountStr);
  const amountMinor = Number.isFinite(amount)
    ? toMinorUnits(amount, currency)
    : 0;
  const suggestedMinor = toMinorUnits(suggestedAmount, currency);
  const isExcessiveAmount =
    suggestedMinor > 0 && amountMinor > suggestedMinor;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    if (fromMemberId === toMemberId) {
      setError('Payer and recipient must be different trip members.');
      return;
    }
    if (!Number.isFinite(amount) || amountMinor <= 0) {
      setError('Enter a valid settlement amount greater than 0.');
      return;
    }
    const payload = {
      tripId,
      fromMemberId,
      toMemberId,
      amount,
      currency,
      baseCurrency: currency,
      exchangeRateToBase: 1,
      amountInBase: amount,
      method,
      date: new Date().toISOString().slice(0, 10),
      status,
      note: note.trim() || undefined,
    };

    if (!isCloudMode) {
      void addSettlement(payload);
      onClose();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const ok = await addSettlement(payload);
      if (ok) {
        onClose();
      } else {
        setError('Unable to record settlement. Check permissions and try again.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (!fromMember || !toMember) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record Settlement Payment"
      subtitle="Mark this balance as paid to update group totals."
      maxWidth="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Avatar member={fromMember} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#0F172A] truncate">
                {fromMember.shortName}
              </p>
              <p className="text-[11px] text-[#64748B]">Pays</p>
            </div>
          </div>

          <div className="flex flex-col items-center">
            <ArrowRight className="h-4 w-4 text-[#3B5BDB]" />
            <span className="text-[11px] font-bold text-[#3B5BDB] tabular-nums">
              {formatCurrency(amountMinor > 0 ? amount : 0, currency)}
            </span>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <div className="text-right min-w-0">
              <p className="text-xs font-bold text-[#0F172A] truncate">
                {toMember.shortName}
              </p>
              <p className="text-[11px] text-[#64748B]">Receives</p>
            </div>
            <Avatar member={toMember} size="sm" />
          </div>
        </div>

        <div>
          <label
            htmlFor="set-amount"
            className="block text-xs font-semibold text-[#334155] mb-1.5"
          >
            Settlement Amount ({currency})
          </label>
          <input
            id="set-amount"
            type="number"
            step={getCurrencyDecimals(currency) === 0 ? '1' : '0.01'}
            min={getCurrencyDecimals(currency) === 0 ? '1' : '0.01'}
            value={amountStr}
            onChange={(e) => {
              setAmountStr(e.target.value);
              setError('');
            }}
            className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
          {isExcessiveAmount && (
            <p className="text-[11px] font-medium text-[#D97706] mt-1">
              Note: This exceeds the suggested settlement of{' '}
              {formatCurrency(suggestedAmount, currency)}.
            </p>
          )}
        </div>

        <div>
          <span className="block text-xs font-semibold text-[#334155] mb-1.5">
            Payment Method
          </span>
          <div className="flex flex-wrap gap-1.5">
            {METHODS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  method === m
                    ? 'border-[#3B5BDB] bg-[#EDF2FF] text-[#3B5BDB] font-semibold'
                    : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-xs font-semibold text-[#334155] mb-1.5">
            Confirmation Status
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'confirmed', label: 'Confirmed (Paid)' },
                { id: 'pending', label: 'Pending Confirmation' },
              ] as { id: SettlementStatus; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatus(opt.id)}
                className={`px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  status === opt.id
                    ? 'border-[#3B5BDB] bg-[#EDF2FF] text-[#3B5BDB] font-semibold'
                    : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {status === 'pending' && (
            <p className="text-[11px] text-[#D97706] mt-1">
              Pending settlements appear in history and update balances once confirmed.
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="set-note"
            className="block text-xs font-semibold text-[#334155] mb-1.5"
          >
            Reference Note (optional)
          </label>
          <input
            id="set-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Wise transfer ref #4091"
            className="w-full h-9 px-3 rounded-xl border border-[#E2E8F0] text-xs focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-[#E11D48]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E2E8F0]">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={amountMinor <= 0 || fromMemberId === toMemberId || submitting}
          >
            {submitting ? 'Recording...' : 'Confirm Settlement'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
