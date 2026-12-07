import React, { useState } from 'react';
import { CurrencyCode, Expense } from '../../types';
import {
  formatCurrency,
  fromMinorUnits,
  getExpenseAmountInCurrency,
  toMinorUnits,
} from '../../utils/currency';
import { Card } from '../ui/Card';

interface DailyTrendChartProps {
  expenses: Expense[];
  currency: CurrencyCode;
}

export const DailyTrendChart: React.FC<DailyTrendChartProps> = ({
  expenses,
  currency,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const byDate = new Map<string, number>();
  for (const exp of expenses) {
    const valMinor = toMinorUnits(
      getExpenseAmountInCurrency(exp, currency),
      currency
    );
    byDate.set(exp.date, (byDate.get(exp.date) ?? 0) + valMinor);
  }

  const series = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, amountMinor]) => ({
      date,
      label: date.slice(5), // MM-DD
      amount: fromMinorUnits(amountMinor, currency),
    }));

  const maxAmount = Math.max(1, ...series.map((s) => s.amount));
  const avgAmount =
    series.length > 0
      ? series.reduce((a, b) => a + b.amount, 0) / series.length
      : 0;

  return (
    <Card className="p-5 flex flex-col justify-between h-full">
      <div className="flex items-start justify-between gap-2 mb-4">
        <div>
          <h3 className="text-base font-bold text-[#0F172A]">
            Daily Expenditure Trend
          </h3>
          <p className="text-xs text-[#64748B]">
            Daily spend normalized to {currency}
          </p>
        </div>
        {series.length > 0 && (
          <div className="text-right">
            <span className="text-[11px] text-[#64748B] block">Daily avg</span>
            <span className="text-xs font-bold text-[#3B5BDB] tabular-nums">
              {formatCurrency(avgAmount, currency)}
            </span>
          </div>
        )}
      </div>

      {series.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#64748B]">
          No daily expenditure data yet.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative h-48 flex items-end gap-2 sm:gap-3 pt-6 pb-2 border-b border-[#E2E8F0]">
            {/* Average dashed line */}
            <div
              className="absolute inset-x-0 border-t border-dashed border-[#94A3B8]/60 pointer-events-none"
              style={{
                bottom: `${Math.min(92, (avgAmount / maxAmount) * 85 + 8)}%`,
              }}
            />

            {series.map((item, idx) => {
              const heightPct = Math.max(8, (item.amount / maxAmount) * 86);
              const isHovered = hoveredIdx === idx;
              return (
                <div
                  key={item.date}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="flex-1 flex flex-col items-center justify-end h-full min-w-0 group relative"
                >
                  {isHovered && (
                    <div className="absolute -top-2 z-10 bg-[#0F172A] text-white text-[10px] font-semibold px-2 py-1 rounded-md whitespace-nowrap shadow-sm tabular-nums">
                      {item.date}: {formatCurrency(item.amount, currency)}
                    </div>
                  )}
                  <div
                    className={`w-full max-w-[42px] rounded-t-lg transition-all duration-200 ${
                      isHovered ? 'bg-[#F0523A]' : 'bg-[#3B5BDB]'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {series.map((item) => (
              <div
                key={item.date}
                className="flex-1 text-center text-[10px] font-medium text-[#64748B] tabular-nums truncate"
              >
                {item.label}
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
};
