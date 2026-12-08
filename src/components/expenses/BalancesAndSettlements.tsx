import React, { useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Trip } from '../../types';
import { formatCurrency, toMinorUnits } from '../../utils/currency';
import {
  calculateDirectDebts,
  calculateMemberBalances,
  getMemberById,
  simplifyDebts,
  SuggestedTransfer,
} from '../../utils/settlements';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SettlementModal } from './SettlementModal';

export const BalancesAndSettlements: React.FC<{
  trip: Trip;
  section?: 'all' | 'balances' | 'settlement';
}> = ({ trip, section = 'all' }) => {
  const {
    members,
    expenses,
    settlements,
    currentUserId,
    confirmSettlement,
    deleteSettlement,
    showConfirm,
    isCurrentUserTripAdmin,
  } = useApp();
  const isAdmin = isCurrentUserTripAdmin(trip);
  const myMembership = trip.tripMembers?.find(
    (tm) => tm.memberId === currentUserId
  );
  const isActiveMember = !myMembership || myMembership.status === 'active';
  const [simplifiedMode, setSimplifiedMode] = useState(true);
  const [pendingTransfer, setPendingTransfer] =
    useState<SuggestedTransfer | null>(null);

  const tripExpenses = expenses.filter((e) => e.tripId === trip.id);
  const tripSettlements = settlements.filter((s) => s.tripId === trip.id);

  const balances = calculateMemberBalances(
    trip.memberIds,
    tripExpenses,
    tripSettlements,
    trip.baseCurrency
  );

  const transfers = simplifiedMode
    ? simplifyDebts(balances, trip.baseCurrency)
    : calculateDirectDebts(
        trip.memberIds,
        tripExpenses,
        tripSettlements,
        trip.baseCurrency
      );

  const allSettled = transfers.length === 0;

  const showBalances = section === 'all' || section === 'balances';
  const showSettlement = section === 'all' || section === 'settlement';

  return (
    <div className="space-y-6">
      {/* Individual Balance Cards */}
      {showBalances && (
      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">
              Individual Member Balances
            </h3>
            <p className="text-xs text-[#64748B]">
              Paid vs consumed share in {trip.baseCurrency}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {balances.map((b) => {
            const member = getMemberById(members, b.memberId);
            if (!member) return null;
            const netMinor = toMinorUnits(b.netBalance, trip.baseCurrency);
            const isPositive = netMinor > 0;
            const isNegative = netMinor < 0;
            const isMe = member.id === currentUserId;

            return (
              <Card
                key={b.memberId}
                className={`p-4 ${isMe ? 'ring-1 ring-[#3B5BDB]/30' : ''}`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar member={member} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F172A] truncate">
                        {member.shortName}
                        {isMe && (
                          <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EDF2FF] text-[#3B5BDB]">
                            You
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        {member.role}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={
                      isPositive ? 'emerald' : isNegative ? 'rose' : 'neutral'
                    }
                  >
                    {isPositive ? 'Owed' : isNegative ? 'Owes' : 'Settled'}
                  </Badge>
                </div>

                <div className="pt-2 border-t border-[#F1F5F9] space-y-1.5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-[#64748B]">Net balance</span>
                    <span
                      className={`text-lg font-extrabold tabular-nums ${
                        isPositive
                          ? 'text-[#059669]'
                          : isNegative
                          ? 'text-[#E11D48]'
                          : 'text-[#475569]'
                      }`}
                    >
                      {b.netBalance === 0
                        ? formatCurrency(0, trip.baseCurrency)
                        : formatCurrency(b.netBalance, trip.baseCurrency, {
                            showSign: true,
                          })}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-[#64748B] tabular-nums">
                    <span>Paid: {formatCurrency(b.paid, trip.baseCurrency)}</span>
                    <span>
                      Share: {formatCurrency(b.consumed, trip.baseCurrency)}
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
      )}

      {/* Settlement Plan */}
      {showSettlement && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                Settlement Plan
                {simplifiedMode && !allSettled && (
                  <Badge variant="indigo">
                    <Sparkles className="h-3 w-3" />
                    Simplified ({transfers.length}{' '}
                    {transfers.length === 1 ? 'transfer' : 'transfers'})
                  </Badge>
                )}
              </h3>
              <p className="text-xs text-[#64748B]">
                Minimal payments to square up everyone in {trip.title}
              </p>
            </div>

            <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setSimplifiedMode(true)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  simplifiedMode
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Simplified
              </button>
              <button
                type="button"
                onClick={() => setSimplifiedMode(false)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  !simplifiedMode
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Direct
              </button>
            </div>
          </div>

          {allSettled ? (
            <Card className="p-8 text-center">
              <div className="h-11 w-11 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h4 className="text-base font-bold text-[#0F172A]">
                All squared up!
              </h4>
              <p className="text-xs text-[#64748B] mt-1">
                {tripExpenses.length === 0
                  ? `No expenses logged for ${trip.title} yet — record an expense to calculate balances and transfer suggestions.`
                  : `Every traveler in ${trip.title} is completely settled.`}
              </p>
            </Card>
          ) : (
            <div className="space-y-2.5">
              {transfers.map((tr, idx) => {
                const from = getMemberById(members, tr.fromMemberId);
                const to = getMemberById(members, tr.toMemberId);
                if (!from || !to) return null;
                return (
                  <Card
                    key={`${tr.fromMemberId}-${tr.toMemberId}-${idx}`}
                    className="p-4 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar member={from} size="sm" />
                      <div className="flex items-center gap-2 text-sm min-w-0 flex-wrap">
                        <span className="font-bold text-[#0F172A]">
                          {from.shortName}
                        </span>
                        <span className="text-xs text-[#64748B] inline-flex items-center gap-1">
                          pays <ArrowRight className="h-3.5 w-3.5 text-[#3B5BDB]" />
                        </span>
                        <Avatar member={to} size="xs" />
                        <span className="font-bold text-[#0F172A]">
                          {to.shortName}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 ml-auto">
                      <span className="text-base font-extrabold text-[#0F172A] tabular-nums">
                        {formatCurrency(tr.amount, trip.baseCurrency)}
                      </span>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => setPendingTransfer(tr)}
                      >
                        Settle Up
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Recorded Settlements History */}
        <div className="lg:col-span-5 space-y-3">
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">
              Settlement History
            </h3>
            <p className="text-xs text-[#64748B]">
              {tripSettlements.length} recorded{' '}
              {tripSettlements.length === 1 ? 'payment' : 'payments'}
            </p>
          </div>

          <Card className="divide-y divide-[#F1F5F9]">
            {tripSettlements.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                No settlements recorded yet for this trip.
              </div>
            ) : (
              tripSettlements.map((st) => {
                const from = getMemberById(members, st.fromMemberId);
                const to = getMemberById(members, st.toMemberId);
                const isPending = st.status === 'pending';
                const canConfirm =
                  isPending && (isAdmin || st.toMemberId === currentUserId);
                const canDelete =
                  isAdmin ||
                  (isActiveMember &&
                    (st.createdBy === currentUserId ||
                      st.fromMemberId === currentUserId));
                return (
                  <div
                    key={st.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-xs font-semibold text-[#0F172A] truncate">
                          {from?.shortName} paid {to?.shortName}
                        </p>
                        <Badge variant={isPending ? 'amber' : 'emerald'}>
                          {isPending ? 'Pending' : 'Confirmed'}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        {st.date} · {st.method}
                        {st.note ? ` · ${st.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-xs font-bold tabular-nums mr-1 ${
                          isPending ? 'text-[#D97706]' : 'text-[#059669]'
                        }`}
                      >
                        {formatCurrency(st.amount, st.currency)}
                      </span>
                      {canConfirm && (
                        <button
                          type="button"
                          onClick={() => confirmSettlement(st.id)}
                          aria-label={`Confirm settlement from ${from?.shortName ?? 'member'}`}
                          title="Confirm receipt"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#ECFDF5] text-[#059669] hover:bg-[#D1FAE5] text-[11px] font-semibold cursor-pointer transition-colors"
                        >
                          <Check className="h-3 w-3" />
                          Confirm
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() =>
                            showConfirm({
                              title: 'Delete settlement?',
                              description: `Remove ${formatCurrency(
                                st.amount,
                                st.currency
                              )} payment from ${from?.shortName ?? 'member'} to ${
                                to?.shortName ?? 'member'
                              }? Group balances will recalculate immediately.`,
                              confirmLabel: 'Delete',
                              variant: 'danger',
                              onConfirm: () => deleteSettlement(st.id),
                            })
                          }
                          aria-label={`Delete settlement from ${from?.shortName ?? 'member'}`}
                          title="Delete settlement"
                          className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#FFF1F2] hover:text-[#E11D48] cursor-pointer transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </Card>
        </div>
      </div>
      )}

      {pendingTransfer && (
        <SettlementModal
          open={Boolean(pendingTransfer)}
          onClose={() => setPendingTransfer(null)}
          tripId={trip.id}
          currency={trip.baseCurrency}
          fromMemberId={pendingTransfer.fromMemberId}
          toMemberId={pendingTransfer.toMemberId}
          suggestedAmount={pendingTransfer.amount}
        />
      )}
    </div>
  );
};
