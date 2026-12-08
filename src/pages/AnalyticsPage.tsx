import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, Calendar, Layers, TrendingUp, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CurrencyCode } from '../types';
import {
  CURRENCY_META,
  formatCurrency,
  fromMinorUnits,
  getExpenseAmountInCurrency,
  toMinorUnits,
} from '../utils/currency';
import { calculateMemberBalances, getMemberById } from '../utils/settlements';
import { Avatar } from '../components/ui/Avatar';
import { Card } from '../components/ui/Card';
import { EmptyState, WorkspaceErrorState } from '../components/ui/EmptyState';
import { AnalyticsPageSkeleton } from '../components/ui/Skeleton';
import { CategoryChart } from '../components/analytics/CategoryChart';
import { DailyTrendChart } from '../components/analytics/DailyTrendChart';
import { PaidVsConsumedChart } from '../components/analytics/PaidVsConsumedChart';

export const AnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    trips,
    expenses,
    settlements,
    members,
    preferredCurrency,
    dataLoading,
    isSyncing,
    workspaceError,
    refreshWorkspace,
    setCreateTripModalOpen,
    openQuickExpense,
  } = useApp();
  const [selectedTripId, setSelectedTripId] = useState<string>('all');
  const [displayCurrency, setDisplayCurrency] =
    useState<CurrencyCode>(preferredCurrency);

  useEffect(() => {
    setDisplayCurrency(preferredCurrency);
  }, [preferredCurrency]);

  if ((dataLoading || isSyncing) && trips.length === 0) {
    return <AnalyticsPageSkeleton />;
  }

  if (workspaceError && trips.length === 0) {
    return (
      <WorkspaceErrorState
        title="Unable to load analytics"
        message={workspaceError}
        onRetry={() => void refreshWorkspace()}
        retrying={dataLoading}
      />
    );
  }

  const activeTrip =
    selectedTripId === 'all'
      ? null
      : trips.find((t) => t.id === selectedTripId) ?? null;

  const effectiveCurrency = activeTrip
    ? activeTrip.baseCurrency
    : displayCurrency;

  const scopedExpenses =
    selectedTripId === 'all'
      ? expenses
      : expenses.filter((e) => e.tripId === selectedTripId);

  const scopedSettlements =
    selectedTripId === 'all'
      ? settlements
      : settlements.filter((s) => s.tripId === selectedTripId);

  const scopedMemberIds = activeTrip
    ? activeTrip.memberIds
    : members.map((m) => m.id);

  const balances = calculateMemberBalances(
    scopedMemberIds,
    scopedExpenses,
    scopedSettlements,
    effectiveCurrency
  );

  const totalSpendMinor = scopedExpenses.reduce(
    (sum, e) =>
      sum +
      toMinorUnits(
        getExpenseAmountInCurrency(e, effectiveCurrency),
        effectiveCurrency
      ),
    0
  );
  const totalSpend = fromMinorUnits(totalSpendMinor, effectiveCurrency);

  // Top Category
  const catMap = new Map<string, number>();
  const dayMap = new Map<string, number>();
  for (const exp of scopedExpenses) {
    const valMinor = toMinorUnits(
      getExpenseAmountInCurrency(exp, effectiveCurrency),
      effectiveCurrency
    );
    catMap.set(exp.category, (catMap.get(exp.category) ?? 0) + valMinor);
    dayMap.set(exp.date, (dayMap.get(exp.date) ?? 0) + valMinor);
  }
  const topCategoryEntry = Array.from(catMap.entries()).sort(
    (a, b) => b[1] - a[1]
  )[0];
  const peakDayEntry = Array.from(dayMap.entries()).sort(
    (a, b) => b[1] - a[1]
  )[0];
  const topCategory = topCategoryEntry
    ? ([
        topCategoryEntry[0],
        fromMinorUnits(topCategoryEntry[1], effectiveCurrency),
      ] as const)
    : undefined;
  const peakDay = peakDayEntry
    ? ([
        peakDayEntry[0],
        fromMinorUnits(peakDayEntry[1], effectiveCurrency),
      ] as const)
    : undefined;
  const avgPerPerson =
    scopedMemberIds.length > 0
      ? fromMinorUnits(
          Math.round(totalSpendMinor / scopedMemberIds.length),
          effectiveCurrency
        )
      : 0;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
            Spending &amp; Group Analytics
          </h2>
          <p className="text-sm text-[#64748B] mt-0.5">
            Category breakdowns, daily spending velocity, and paid-vs-consumed comparisons.
          </p>
        </div>

        {trips.length > 0 && (
          <div className="flex items-center gap-2.5 flex-wrap">
            <select
              aria-label="Scope analytics by trip"
              value={selectedTripId}
              onChange={(e) => setSelectedTripId(e.target.value)}
              className="h-9 px-3 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0F172A]"
            >
              <option value="all">All Trips Combined</option>
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.baseCurrency})
                </option>
              ))}
            </select>

            {selectedTripId === 'all' && (
              <select
                aria-label="Normalized display currency"
                value={displayCurrency}
                onChange={(e) =>
                  setDisplayCurrency(e.target.value as CurrencyCode)
                }
                className="h-9 px-3 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0F172A]"
              >
                {Object.keys(CURRENCY_META).map((c) => (
                  <option key={c} value={c}>
                    Normalize: {c}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      {trips.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" />}
          title="No trip data to analyze yet"
          description="Create your first trip or join one via invite code, then log expenses to see category charts, daily spending trends, and traveler shares."
          actionLabel="Create New Trip"
          onAction={() => setCreateTripModalOpen(true)}
          secondaryActionLabel="Join via Invite Code"
          onSecondaryAction={() => navigate('/join')}
        />
      ) : scopedExpenses.length === 0 ? (
        <EmptyState
          icon={<TrendingUp className="h-5 w-5" />}
          title="No expenses recorded yet"
          description={
            activeTrip
              ? `Log an expense in "${activeTrip.title}" or switch back to all trips to view spending charts.`
              : 'Record shared expenses in any trip workspace to populate category, daily velocity, and paid-vs-consumed charts.'
          }
          actionLabel="Log Expense"
          onAction={() =>
            openQuickExpense({ tripId: activeTrip?.id ?? trips[0]?.id })
          }
          secondaryActionLabel={
            selectedTripId !== 'all' ? 'Show All Trips' : undefined
          }
          onSecondaryAction={
            selectedTripId !== 'all' ? () => setSelectedTripId('all') : undefined
          }
        />
      ) : (
      <>
      {/* Insight KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-[#64748B] font-medium">
            <span>Total Expenditure</span>
            <TrendingUp className="h-4 w-4 text-[#3B5BDB]" />
          </div>
          <p className="text-2xl font-extrabold text-[#0F172A] mt-1.5 tabular-nums">
            {formatCurrency(totalSpend, effectiveCurrency)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            {scopedExpenses.length} transactions analyzed
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-[#64748B] font-medium">
            <span>Avg Spend / Traveler</span>
            <Users className="h-4 w-4 text-[#0D9488]" />
          </div>
          <p className="text-2xl font-extrabold text-[#0F172A] mt-1.5 tabular-nums">
            {formatCurrency(avgPerPerson, effectiveCurrency)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            Across {scopedMemberIds.length} group members
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-[#64748B] font-medium">
            <span>Top Category</span>
            <Layers className="h-4 w-4 text-[#F0523A]" />
          </div>
          <p className="text-lg font-extrabold text-[#0F172A] mt-2 truncate">
            {topCategory ? topCategory[0] : '—'}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
            {topCategory
              ? formatCurrency(topCategory[1], effectiveCurrency)
              : 'No data'}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-[#64748B] font-medium">
            <span>Peak Spending Day</span>
            <Calendar className="h-4 w-4 text-[#D97706]" />
          </div>
          <p className="text-lg font-extrabold text-[#0F172A] mt-2 tabular-nums">
            {peakDay ? peakDay[0] : '—'}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
            {peakDay
              ? formatCurrency(peakDay[1], effectiveCurrency)
              : 'No data'}
          </p>
        </Card>
      </div>

      {/* Category & Daily Trend Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <CategoryChart
          expenses={scopedExpenses}
          currency={effectiveCurrency}
        />
        <DailyTrendChart
          expenses={scopedExpenses}
          currency={effectiveCurrency}
        />
      </div>

      {/* Paid vs Consumed & Individual Spending Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7">
          <PaidVsConsumedChart
            balances={balances}
            members={members}
            currency={effectiveCurrency}
          />
        </div>

        <div className="lg:col-span-5">
          <Card className="p-5 h-full">
            <h3 className="text-base font-bold text-[#0F172A]">
              Individual Spending Table
            </h3>
            <p className="text-xs text-[#64748B] mb-4">
              Share of total group consumption per traveler
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-[#64748B]">
                    <th className="py-2 pr-2">Traveler</th>
                    <th className="py-2 px-2 text-right">Paid</th>
                    <th className="py-2 px-2 text-right">Consumed</th>
                    <th className="py-2 pl-2 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {balances.map((b) => {
                    const member = getMemberById(members, b.memberId);
                    if (!member) return null;
                    const sharePct =
                      totalSpend > 0 ? (b.consumed / totalSpend) * 100 : 0;
                    return (
                      <tr key={b.memberId}>
                        <td className="py-2.5 pr-2">
                          <div className="flex items-center gap-2">
                            <Avatar member={member} size="xs" />
                            <span className="font-semibold text-[#0F172A]">
                              {member.shortName}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-semibold text-[#0F172A] tabular-nums">
                          {formatCurrency(b.paid, effectiveCurrency)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-[#475569] tabular-nums">
                          {formatCurrency(b.consumed, effectiveCurrency)}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-semibold text-[#3B5BDB] tabular-nums">
                          {sharePct.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
      </>
      )}
    </div>
  );
};
