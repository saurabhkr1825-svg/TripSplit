import React from 'react';
import { CurrencyCode, Member } from '../../types';
import { formatCurrency, toMinorUnits } from '../../utils/currency';
import { getMemberById, MemberBalanceSummary } from '../../utils/settlements';
import { Avatar } from '../ui/Avatar';
import { Card } from '../ui/Card';

interface PaidVsConsumedChartProps {
  balances: MemberBalanceSummary[];
  members: Member[];
  currency: CurrencyCode;
}

export const PaidVsConsumedChart: React.FC<PaidVsConsumedChartProps> = ({
  balances,
  members,
  currency,
}) => {
  const maxVal = Math.max(
    1,
    ...balances.flatMap((b) => [b.paid, b.consumed])
  );

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-5">
        <div>
          <h3 className="text-base font-bold text-[#0F172A]">
            Paid vs Consumed Comparison
          </h3>
          <p className="text-xs text-[#64748B]">
            Out-of-pocket payments compared with actual group consumption share
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-[#334155] font-medium">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#3B5BDB]" />
            Paid
          </span>
          <span className="flex items-center gap-1.5 text-[#334155] font-medium">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#CBD5E1]" />
            Consumed
          </span>
        </div>
      </div>

      <div className="space-y-4">
        {balances.map((b) => {
          const member = getMemberById(members, b.memberId);
          if (!member) return null;

          const paidPct = (b.paid / maxVal) * 100;
          const consumedPct = (b.consumed / maxVal) * 100;
          const diff = b.paid - b.consumed;
          const diffMinor = toMinorUnits(diff, currency);

          return (
            <div key={b.memberId} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Avatar member={member} size="xs" />
                  <span className="font-semibold text-[#0F172A] truncate">
                    {member.name}
                  </span>
                </div>
                <span
                  className={`font-bold tabular-nums shrink-0 ${
                    diffMinor > 0
                      ? 'text-[#059669]'
                      : diffMinor < 0
                      ? 'text-[#E11D48]'
                      : 'text-[#64748B]'
                  }`}
                >
                  {diffMinor === 0
                    ? 'Even'
                    : `${diffMinor > 0 ? '+' : ''}${formatCurrency(diff, currency)}`}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#3B5BDB] transition-all duration-300"
                      style={{ width: `${paidPct}%` }}
                    />
                  </div>
                  <span className="w-20 text-right text-[11px] font-semibold text-[#0F172A] tabular-nums">
                    {formatCurrency(b.paid, currency)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#94A3B8] transition-all duration-300"
                      style={{ width: `${consumedPct}%` }}
                    />
                  </div>
                  <span className="w-20 text-right text-[11px] font-medium text-[#64748B] tabular-nums">
                    {formatCurrency(b.consumed, currency)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
};
