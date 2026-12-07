import React, { useState } from 'react';
import { CurrencyCode, Expense, ExpenseCategory } from '../../types';
import {
  formatCurrency,
  fromMinorUnits,
  getExpenseAmountInCurrency,
  toMinorUnits,
} from '../../utils/currency';
import { Card } from '../ui/Card';

const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  Accommodation: '#3B5BDB',
  'Food & Dining': '#F0523A',
  Transport: '#0D9488',
  Activities: '#D97706',
  Groceries: '#10B981',
  Other: '#64748B',
};

interface CategoryChartProps {
  expenses: Expense[];
  currency: CurrencyCode;
}

export const CategoryChart: React.FC<CategoryChartProps> = ({
  expenses,
  currency,
}) => {
  const [hoveredCat, setHoveredCat] = useState<ExpenseCategory | null>(null);

  const totals = new Map<ExpenseCategory, number>();
  for (const exp of expenses) {
    const valMinor = toMinorUnits(
      getExpenseAmountInCurrency(exp, currency),
      currency
    );
    totals.set(exp.category, (totals.get(exp.category) ?? 0) + valMinor);
  }

  const rows = Array.from(totals.entries())
    .map(([category, amountMinor]) => ({
      category,
      amount: fromMinorUnits(amountMinor, currency),
    }))
    .sort((a, b) => b.amount - a.amount);

  const grandTotal = rows.reduce((acc, r) => acc + r.amount, 0);

  // Donut segments
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  const focusedRow = hoveredCat
    ? rows.find((r) => r.category === hoveredCat)
    : rows[0];

  return (
    <Card className="p-5 flex flex-col justify-between h-full">
      <div className="mb-4">
        <h3 className="text-base font-bold text-[#0F172A]">
          Category Breakdown
        </h3>
        <p className="text-xs text-[#64748B]">
          Distribution across accommodation, dining, transit &amp; activities
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#64748B]">
          No expenses recorded in this selection.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
          {/* SVG Donut */}
          <div className="sm:col-span-5 flex items-center justify-center">
            <div className="relative w-36 h-36">
              <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="#F1F5F9"
                  strokeWidth="16"
                />
                {rows.map((r) => {
                  const pct = grandTotal > 0 ? r.amount / grandTotal : 0;
                  const dash = pct * circumference;
                  const offset = -cumulative * circumference;
                  cumulative += pct;
                  const isHovered = hoveredCat === r.category;
                  return (
                    <circle
                      key={r.category}
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke={CATEGORY_COLORS[r.category]}
                      strokeWidth={isHovered ? 19 : 16}
                      strokeDasharray={`${dash} ${circumference}`}
                      strokeDashoffset={offset}
                      onMouseEnter={() => setHoveredCat(r.category)}
                      onMouseLeave={() => setHoveredCat(null)}
                      className="transition-all duration-150 cursor-pointer"
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
                <span className="text-[10px] font-medium text-[#64748B] truncate max-w-full">
                  {focusedRow ? focusedRow.category : 'Total'}
                </span>
                <span className="text-sm font-extrabold text-[#0F172A] tabular-nums">
                  {focusedRow
                    ? `${Math.round((focusedRow.amount / grandTotal) * 100)}%`
                    : formatCurrency(grandTotal, currency, { compact: true })}
                </span>
              </div>
            </div>
          </div>

          {/* Legend & Bars */}
          <div className="sm:col-span-7 space-y-2.5">
            {rows.map((r) => {
              const pct = grandTotal > 0 ? (r.amount / grandTotal) * 100 : 0;
              return (
                <div
                  key={r.category}
                  onMouseEnter={() => setHoveredCat(r.category)}
                  onMouseLeave={() => setHoveredCat(null)}
                  className={`rounded-lg px-2 py-1 transition-colors cursor-default ${
                    hoveredCat === r.category ? 'bg-[#F8FAFC]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="flex items-center gap-2 font-medium text-[#334155]">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: CATEGORY_COLORS[r.category] }}
                      />
                      {r.category}
                    </span>
                    <span className="font-bold text-[#0F172A] tabular-nums">
                      {formatCurrency(r.amount, currency)}{' '}
                      <span className="font-normal text-[#64748B]">
                        ({pct.toFixed(0)}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: CATEGORY_COLORS[r.category],
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
};
